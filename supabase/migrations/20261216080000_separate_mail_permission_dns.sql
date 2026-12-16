-- Separate a deliberate send approval from DNS data hygiene. No outreach or data backfill.
alter table public.freight_contacts
 add column if not exists mail_send_reviewed_at timestamptz,
 add column if not exists mail_dns_result text check(mail_dns_result in ('domain_ok','invalid')),
 add column if not exists mail_dns_checked_at timestamptz;

create or replace function public.freight_mail_reset_address_review()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if new.channel is distinct from old.channel or lower(btrim(new.value)) is distinct from lower(btrim(old.value)) then
   new.mail_send_reviewed_at:=null; new.mail_dns_result:=null; new.mail_dns_checked_at:=null;
   if new.channel='邮箱' then new.status:='待核实'; new.email_allowed:=false; end if;
 end if;
 if new.email_allowed is distinct from true then new.mail_send_reviewed_at:=null; end if;
 return new;
end;
$$;
create trigger freight_mail_reset_address_review before update of channel,value,email_allowed on public.freight_contacts
for each row execute function public.freight_mail_reset_address_review();

create or replace function public.freight_mail_contact_ready(status text, allowed boolean, reviewed timestamptz)
returns boolean language sql immutable parallel safe security invoker set search_path='' as $$
 select allowed is true and (status='有效' or (status='待核实' and reviewed is not null))
$$;

CREATE OR REPLACE FUNCTION public.freight_crm_bulk_mail_permission(p_contacts jsonb, p_allowed boolean, p_reason text DEFAULT NULL::text, p_preview boolean DEFAULT true)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare report jsonb;
begin
 if auth.uid() is null then raise exception '请先登录'; end if;
 if not exists(select 1 from public.freight_mail_access a where a.user_id=(select auth.uid())) then
  raise exception '无邮件工作台权限' using errcode='42501';
 end if;
 if p_allowed is null or p_preview is null then raise exception '请选择邮件联系状态'; end if;
 if jsonb_typeof(p_contacts) is distinct from 'array' then raise exception '请选择邮箱'; end if;
 if jsonb_array_length(p_contacts) not between 1 and 200 then raise exception '每次最多操作 200 个邮箱'; end if;
 if not p_allowed and (nullif(btrim(p_reason),'') is null or length(btrim(p_reason))>500) then
  raise exception '请填写停发原因（最多 500 字）';
 end if;
 -- Serialize updates against single-contact changes for all rows sharing a selected address.
 if not p_preview then
  perform 1 from public.freight_contacts c where c.channel='邮箱' and lower(btrim(c.value)) in (
   select lower(btrim(x.email)) from jsonb_to_recordset(p_contacts) as x(id text,email text)
   join public.freight_contacts q on q.id=x.id and q.channel='邮箱' and lower(btrim(q.value))=lower(btrim(x.email))
  ) order by c.id for update of c;
 end if;
 -- Bind each address to the displayed contact ID; moved/deleted rows are skipped.
 with requested as materialized (
  select distinct lower(btrim(x.email)) email,x.id
  from jsonb_to_recordset(p_contacts) as x(id text,email text)
  where length(x.id) between 1 and 150 and length(x.email) between 3 and 254
 ), scope as materialized (
  select r.email,
    bool_or(c.id is not null) as found
  from requested r left join public.freight_contacts c
    on c.id=r.id and c.channel='邮箱' and lower(btrim(c.value))=r.email
  group by r.email
 ), checks as materialized (
  select s.email, case
   when not s.found then '记录已变化'
   when p_allowed and s.email !~ '^[A-Za-z0-9.!#$%&''*+/=?^_`{|}~-]+@[A-Za-z0-9-]+([.][A-Za-z0-9-]+)+$' then '邮箱格式无效'
   when p_allowed and exists(select 1 from public.freight_contacts c where c.channel='邮箱' and lower(btrim(c.value))=s.email
     and (c.status='失效' or nullif(btrim(c.mail_stop_reason),'') is not null)) then '停发或失效，须单独复核'
   when p_allowed and exists(select 1 from public.freight_mail_inbox i where i.bounce_recipient=s.email and i.mail_kind like 'bounce%') then '有退信，须单独复核'
   when not exists(select 1 from public.freight_contacts c where c.channel='邮箱' and lower(btrim(c.value))=s.email
     and (c.email_allowed is distinct from p_allowed or (p_allowed and c.mail_send_reviewed_at is null) or (not p_allowed and c.mail_stop_reason is distinct from btrim(p_reason)))) then '状态已一致'
   else null end as reason
  from scope s
 ), changed as (
  update public.freight_contacts c set email_allowed=p_allowed,
    mail_send_reviewed_at=case when p_allowed then now() else null end,
    mail_stop_reason=case when p_allowed then null else btrim(p_reason) end, updated_at=now()
  from checks r where not p_preview and r.reason is null and c.channel='邮箱' and lower(btrim(c.value))=r.email
   and (c.email_allowed is distinct from p_allowed or (p_allowed and c.mail_send_reviewed_at is null) or (not p_allowed and c.mail_stop_reason is distinct from btrim(p_reason)))
   and (not p_allowed or (c.status<>'失效' and nullif(btrim(c.mail_stop_reason),'') is null))
  returning r.email
 )
 select jsonb_build_object(
  'ready',coalesce((select jsonb_agg(email order by email) from checks where reason is null),'[]'::jsonb),
  'skipped',coalesce((select jsonb_object_agg(email,reason) from checks where reason is not null),'{}'::jsonb),
  'changed_addresses',(select count(distinct email) from changed),
  'changed_records',(select count(*) from changed)
 ) into report;
 return report;
end;
$function$;

create or replace function public.freight_crm_set_mail_permission(p_contact_id text,p_allowed boolean,p_reason text default null)
returns integer language plpgsql security invoker set search_path='' as $$
declare target text; result jsonb; stopped text;
begin
 if auth.uid() is null then raise exception '请先登录'; end if;
 select lower(btrim(value)) into target from public.freight_contacts where id=p_contact_id and channel='邮箱';
 if nullif(target,'') is null then raise exception '找不到此邮箱或无权修改'; end if;
 if length(target)>254 or length(target)<3 or length(p_contact_id)>150 then raise exception '邮箱格式无效，请先更正地址'; end if;
 result:=public.freight_crm_bulk_mail_permission(jsonb_build_array(jsonb_build_object('id',p_contact_id,'email',target)),p_allowed,p_reason,false);
 stopped:=result->'skipped'->>target;
 if stopped is not null and stopped<>'状态已一致' then raise exception '%',stopped; end if;
 return coalesce((result->>'changed_records')::int,0);
end;
$$;

CREATE OR REPLACE FUNCTION public.freight_crm_page(p_filters jsonb DEFAULT '{}'::jsonb, p_offset integer DEFAULT 0, p_limit integer DEFAULT 30, p_mode text DEFAULT 'page'::text, p_ids text[] DEFAULT NULL::text[])
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
 SET jit TO 'off'
AS $function$
declare
 filtered_total integer;
 result jsonb;
 matching text[];
 verified_filter boolean:=coalesce(p_filters->>'contact','')='verified-email' and p_mode in ('page','ids');
 state_filter text:=coalesce(p_filters->>'enrichment','');
 mail_permission text:=coalesce(p_filters->>'mail_permission','');
 mail_group text:=coalesce(p_filters->>'mail_group','');
 mail_sent text:=coalesce(p_filters->>'mail_sent','');
 sent_months integer:=case mail_sent when '1m' then 1 when '3m' then 3 when '6m' then 6 when '12m' then 12 end;
 sent_since timestamptz:=((now() at time zone 'Asia/Shanghai')-make_interval(months=>sent_months)) at time zone 'Asia/Shanghai';
begin
 if p_mode in ('page','ids') and mail_sent='unsent' then
  -- Hidden mail history must not turn into a false "unsent" result.
  if not exists(select 1 from public.freight_mail_access a where a.user_id=(select auth.uid())) then
   raise exception '当前账号无权查看邮件发送记录' using errcode='42501';
  end if;
  if mail_permission not in ('','yes','no') then raise exception '无效邮件联系筛选'; end if;
  with sent as materialized (
   select m.company_id,lower(btrim(m.recipient)) email
   from public.freight_mail_messages m
   where m.status='sent' and m.purpose<>'测试'
  ), sent_companies as (
   -- Company-level history survives removal of the original contact. Only
   -- history without a company ID is attributed by normalized address.
   select company_id from sent where company_id is not null
   union
   select c.company_id from sent s
   join public.freight_contacts c
     on c.channel='邮箱' and btrim(c.value)<>'' and lower(btrim(c.value))=s.email
   where s.company_id is null
  )
  select coalesce(array_agg(c.id),'{}'::text[]) into p_ids
  from public.freight_companies c
  where (p_ids is null or c.id=any(p_ids))
    and not exists(select 1 from sent_companies s where s.company_id=c.id)
    and ((mail_permission='' and mail_group='') or exists (
      select 1 from public.freight_contacts x
      where x.company_id=c.id and x.channel='邮箱' and btrim(x.value)<>''
        and (mail_permission='' or x.email_allowed=(mail_permission='yes'))
        and (mail_group='' or
          (mail_group='__ungrouped' and cardinality(x.mail_groups)=0) or
          (mail_group<>'__ungrouped' and mail_group=any(x.mail_groups)))
    ));
 elsif p_mode in ('page','ids') and mail_sent<>'' then
  if mail_sent not in ('sent','1m','3m','6m','12m') then raise exception '无效的邮件发送时间范围'; end if;
  with sent as materialized (
   select m.company_id,lower(btrim(m.recipient)) email
   from public.freight_mail_messages m
   where m.status='sent' and m.purpose<>'测试'
     and (sent_since is null or m.sent_at between sent_since and now())
  ), matched as (
   -- Keep company-linked history even if the original contact was removed.
   select s.company_id from sent s
   where mail_permission='' and mail_group='' and s.company_id is not null
   union
   select c.company_id from sent s
   join public.freight_contacts c on c.channel='邮箱' and btrim(c.value)<>'' and lower(btrim(c.value))=s.email
    and (s.company_id is null or s.company_id=c.company_id)
   where (mail_permission='' or c.email_allowed=(mail_permission='yes'))
    and (mail_group='' or
      (mail_group='__ungrouped' and cardinality(c.mail_groups)=0) or
      (mail_group<>'__ungrouped' and mail_group=any(c.mail_groups)))
  )
  select coalesce(array_agg(company_id),'{}'::text[]) into p_ids
  from matched where p_ids is null or company_id=any(p_ids);
 elsif p_mode in ('page','ids') and (mail_permission<>'' or mail_group<>'') then
  if mail_permission not in ('','yes','no') then raise exception '无效邮件联系筛选'; end if;
  -- Permission and group must match the same email contact.
  select coalesce(array_agg(distinct c.company_id),'{}'::text[]) into p_ids
  from public.freight_contacts c
  where c.channel='邮箱' and btrim(c.value)<>''
    and (p_ids is null or c.company_id=any(p_ids))
    and (mail_permission='' or c.email_allowed=(mail_permission='yes'))
    and (mail_group='' or
      (mail_group='__ungrouped' and cardinality(c.mail_groups)=0) or
      (mail_group<>'__ungrouped' and mail_group=any(c.mail_groups)));
 end if;
 if verified_filter then
 with scoped as materialized (
   select co.id from public.freight_companies co
   where (p_ids is null or co.id=any(p_ids))
     and co.development_stage is distinct from '暂不开发' and co.id !~* '^CO-[a-f0-9]{20}$'
     and not exists(select 1 from jsonb_array_elements(co.source_refs) s where s->>'source'='landbridge' or (s#>>'{}') like 'LANDBRIDGE-%')
 ), options as materialized (
   select c.company_id, lower(btrim(c.value)) email
   from scoped co join public.freight_contacts c on c.company_id=co.id
   where c.channel='邮箱' and public.freight_mail_contact_ready(c.status,c.email_allowed,c.mail_send_reviewed_at)
     and length(btrim(c.value))<=254 and btrim(c.value) ~ '^[A-Za-z0-9.!#$%&''*+/=?^_`{|}~-]+@[A-Za-z0-9-]+([.][A-Za-z0-9-]+)+$'
     and (mail_permission='' or mail_permission='yes')
     and (mail_group='' or (mail_group='__ungrouped' and cardinality(c.mail_groups)=0)
       or (mail_group<>'__ungrouped' and mail_group=any(c.mail_groups)))
 ), eligible as (
   select distinct o.company_id from options o
   where not exists(select 1 from public.freight_contacts b where b.channel='邮箱' and b.email_allowed=false and lower(btrim(b.value))=o.email)
 )
  select coalesce(array_agg(company_id),'{}'::text[]) into p_ids from eligible;
  p_filters:=(p_filters-'contact')||jsonb_build_object('_verified_email_fast',true);
 end if;
 p_filters:=p_filters-'mail_permission'-'mail_group'-'mail_sent';
 if state_filter<>'' then
  if state_filter not in ('uncollected','running','collected','checked','failed','no_website') then raise exception '无效补全状态'; end if;
  with candidates as materialized (
   select c.id,c.created_at,c.source_refs from public.freight_companies c
   where (p_ids is null or c.id=any(p_ids))
     and (state_filter='no_website' or c.source_refs @? '$[*] ? (exists(@.lead_id) || exists(@.exhibitor_id))')
  ), refs as materialized (
   select c.id as company_id,r from candidates c
   cross join lateral jsonb_array_elements(c.source_refs) r
   where jsonb_typeof(r)='object' and r ?| array['lead_id','exhibitor_id']
  ), active_jobs as materialized (
   select distinct lead_id from public.lead_enrich_jobs where status in ('queued','running')
  ), visible_leads as materialized (
   select id,enrichment_result_category,enrichment_checked_at,source_evidence,website from public.lead_discovery_leads
  ), visible_exhibitors as materialized (
   select id,notes,website,source_url from public.freight_exhibitors
  ), outcomes as (
 select refs.company_id, case
 when l.id in (select lead_id from active_jobs) then 'running'
 when l.enrichment_result_category='new_contacts' then 'collected'
 when l.enrichment_checked_at is not null and l.enrichment_result_category in ('no_new_contacts','already_checked') then 'checked'
 when l.enrichment_checked_at is not null then 'failed'
 when exists(select 1 from jsonb_array_elements(coalesce(l.source_evidence,'[]')) e where e->>'contact_check'=public.freight_crm_clue_key(l.website,null,l.source_evidence)) then 'checked'
 when l.website ~* '^https://' then 'uncollected'
 else 'no_website' end state
 from refs join visible_leads l on l.id=case when refs.r->>'lead_id' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then (refs.r->>'lead_id')::uuid end
 union all
 select refs.company_id, case
 when case when strpos(coalesce(e.notes,''),'[contact-check:')>0 then position('[contact-check:'||public.freight_crm_uri_component(public.freight_crm_clue_key(e.website,e.source_url,'[]'))||']' in coalesce(e.notes,''))>0 else false end then 'checked'
 when e.website ~* '^https://' then 'uncollected'
 else 'no_website' end
 from refs join visible_exhibitors e on e.id=case when refs.r->>'exhibitor_id' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then (refs.r->>'exhibitor_id')::uuid end
  ), ranked as (
   select company_id,min(array_position(array['running','uncollected','collected','failed','checked','no_website'],state)) as priority
   from outcomes group by company_id
  )
  select coalesce(array_agg(c.id order by c.created_at desc,c.id desc),'{}'::text[]) into matching
  from candidates c left join ranked on ranked.company_id=c.id
  where coalesce(priority,6)=array_position(array['running','uncollected','collected','failed','checked','no_website'],state_filter);
  if p_mode in ('page','ids') and not exists (
   select 1 from jsonb_each_text(p_filters-'enrichment') f where coalesce(f.value,'')<>'' and f.key<>'_verified_email_fast'
  ) then
   filtered_total:=cardinality(matching);
   if p_mode='ids' then return jsonb_build_object('total',filtered_total,'ids',matching); end if;
   p_ids:=matching[greatest(p_offset,0)+1:greatest(p_offset,0)+least(greatest(p_limit,1),500)];
   p_offset:=0;
  else
   p_ids:=matching;
  end if;
 end if;
 result:=public.freight_crm_page_before_enrichment(p_filters-'enrichment',p_offset,p_limit,p_mode,p_ids);
 if filtered_total is not null then result:=jsonb_set(result,'{total}',to_jsonb(filtered_total)); end if;
 if p_mode='facets' then
  select result||jsonb_build_object('mail_groups',coalesce(jsonb_agg(to_jsonb(g) order by g.name),'[]'::jsonb)) into result
  from (
   select grp.name,count(distinct co.id) count
   from public.freight_contacts c
   join public.freight_companies co on co.id=c.company_id
   cross join lateral unnest(c.mail_groups) grp(name)
   where c.channel='邮箱' and btrim(c.value)<>'' and btrim(grp.name)<>''
     and (coalesce(p_filters->>'role','')='' or co.role=p_filters->>'role')
   group by grp.name
  ) g;
 end if;
 if p_mode='page' then
  result:=public.freight_crm_page_states(result,case when filtered_total is not null then p_ids end);
 end if;
 return result;
end $function$;

CREATE OR REPLACE FUNCTION public.freight_crm_page_states(payload jsonb, sorted_ids text[] DEFAULT NULL::text[])
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
 SET jit TO 'off'
AS $function$
 with companies as materialized (
   select company, pos
   from jsonb_array_elements(coalesce(payload->'companies','[]'::jsonb)) with ordinality t(company,pos)
 ), contact_flags as materialized (
   select x.company_id,x.status,public.freight_mail_contact_ready(x.status,x.email_allowed,x.mail_send_reviewed_at) as ready,
    length(btrim(x.value))<=254 and btrim(x.value) ~ '^[A-Za-z0-9.!#$%&''*+/=?^_`{|}~-]+@[A-Za-z0-9-]+([.][A-Za-z0-9-]+)+$' as format_ok,
    exists(select 1 from public.freight_contacts d where d.channel='邮箱' and d.email_allowed=false and lower(btrim(d.value))=lower(btrim(x.value))) as blocked
   from public.freight_contacts x join companies co on x.company_id=co.company->>'id'
   where x.channel='邮箱' and btrim(x.value)<>''
 ), contact_state as (
   select f.company_id,case
    when bool_or(f.format_ok and f.ready and not f.blocked) then '可联系'
    when bool_or(f.format_ok and f.status<>'失效') then '停发、退信或未允许联系'
    else '邮箱失效或格式无效' end as reason
   from contact_flags f group by f.company_id
 ), refs as materialized (
   select c.pos,r.ref,r.idx,
     case when jsonb_typeof(r.ref)='object' and (r.ref ? 'lead_id' or r.ref ? 'exhibitor_id')
          then public.freight_crm_enrichment_state(jsonb_build_array(r.ref))
          else 'no_website' end as state
   from companies c
   cross join lateral jsonb_array_elements(coalesce(c.company->'source_refs','[]'::jsonb)) with ordinality r(ref,idx)
 ), grouped as (
   select pos,jsonb_agg(case when jsonb_typeof(ref)='object'
       then ref||jsonb_build_object('_enrichment_state',state) else ref end order by idx) as sources,
     (array_agg(state order by array_position(array['running','uncollected','collected','failed','checked','no_website'],state)))[1] as state
   from refs group by pos
 )
 select jsonb_set(payload,'{companies}',coalesce(jsonb_agg(
   c.company||jsonb_build_object('source_refs',coalesce(g.sources,'[]'::jsonb),
    '_enrichment_state',coalesce(g.state,'no_website'),
    '_mail_contact_reason',case when c.company->>'development_stage'='暂不开发' or (c.company->>'id')~*'^CO-[a-f0-9]{20}$'
      or exists(select 1 from jsonb_array_elements(coalesce(c.company->'source_refs','[]'::jsonb)) q where q->>'source'='landbridge' or q#>>'{}' like 'LANDBRIDGE-%')
      then '暂不开发' else coalesce(m.reason,'没有邮箱') end,
    '_lower_priority',coalesce(g.state in ('collected','checked','failed','running'),false))
   order by array_position(sorted_ids,c.company->>'id'),c.pos
 ),'[]'::jsonb))
 from companies c left join grouped g using(pos) left join contact_state m on m.company_id=c.company->>'id'
$function$;

CREATE OR REPLACE FUNCTION public.freight_crm_selected_mail(p_company_ids text[])
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
 SET jit TO 'off'
AS $function$
declare result jsonb;
begin
 if not exists(select 1 from public.freight_mail_access a where a.user_id=(select auth.uid())) then
  raise exception '无邮件工作台权限' using errcode='42501';
 end if;
 if coalesce(cardinality(p_company_ids),0) not between 1 and 50 or exists(
  select 1 from unnest(p_company_ids) id where id is null or id !~ '^[-[:alnum:]_.:]{1,150}$'
 ) then raise exception '请重新选择客户（每个查询最多50家）' using errcode='22023'; end if;
 with orgs as materialized (
  select id,company_name,status,role,region,addresses,source_refs,development_stage,
    current_routes,historical_routes,is_key_customer
  from public.freight_companies where id=any(p_company_ids)
 ), scoped as materialized (
  select x.id,x.company_id,x.name,x.channel,x.value,x.status,x.email_allowed,x.mail_groups,x.mail_send_reviewed_at,x.mail_dns_result
  from orgs o join public.freight_contacts x on x.company_id=o.id and x.channel='邮箱'
 ), addresses as materialized (
  select coalesce(array_agg(distinct lower(btrim(value))) filter(where btrim(value)<>''),'{}'::text[]) as emails from scoped
 ), stopped as materialized (
  select distinct lower(btrim(value)) as email from public.freight_contacts
  where channel='邮箱' and email_allowed=false and lower(btrim(value))=any((select emails from addresses)::text[])
 ), flags as (
  select lower(btrim(recipient)) email,
    max(coalesce(sent_at,created_at)) filter (where status='sent' and purpose<>'测试') non_test_sent,
    max(coalesce(sent_at,created_at)) filter (where status='sent' and purpose='测试') test_sent,
    bool_or(status in ('scheduled','sending','unknown')) in_progress
  from public.freight_mail_messages
  where (purpose='开发客户' or (purpose<>'测试' and status='sent') or status in ('scheduled','sending','unknown') or (purpose='测试' and status='sent'))
    and lower(btrim(recipient))=any((select emails from addresses)::text[])
  group by 1
 )
 select jsonb_build_object(
  'companies',coalesce((select jsonb_agg(to_jsonb(o) order by o.id) from orgs o),'[]'::jsonb),
  'contacts',coalesce((select jsonb_agg(to_jsonb(x) order by x.id) from scoped x),'[]'::jsonb),
  'blocked',coalesce((select jsonb_agg(email order by email) from stopped),'[]'::jsonb),
  'states',coalesce((select jsonb_agg(to_jsonb(f) order by f.email) from flags f),'[]'::jsonb)
 ) into result;
 return result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.freight_mail_new_customers_by_day(p_day date, p_after text DEFAULT ''::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
 SET jit TO 'off'
AS $function$
declare result jsonb;
begin
 if not exists(select 1 from public.freight_mail_access a where a.user_id=(select auth.uid())) then
  raise exception '无邮件工作台读取权限' using errcode='42501';
 end if;
 if p_day is null or p_day > (now() at time zone 'Asia/Shanghai')::date then
  raise exception '请选择有效的客户建档日期' using errcode='22023';
 end if;

 with day_companies as materialized (
  select c.id,c.company_name,c.status,c.role,c.region,c.addresses,c.current_routes,
         c.historical_routes,c.source_refs,c.development_stage,c.is_key_customer
  from public.freight_companies c
  where c.created_at >= (p_day::timestamp at time zone 'Asia/Shanghai')
    and c.created_at < ((p_day + 1)::timestamp at time zone 'Asia/Shanghai')
    and c.id > coalesce(p_after,'')
  order by c.id limit 200
 ), eligible_companies as materialized (
  select c.* from day_companies c
  where coalesce(c.development_stage,'') <> '暂不开发' and c.id !~* '^CO-[a-f0-9]{20}$'
    and not exists (
      select 1 from jsonb_array_elements(c.source_refs) item
      where item @> '{"source":"landbridge"}'::jsonb
         or (jsonb_typeof(item)='string' and left(item #>> '{}',11) = 'LANDBRIDGE-')
    )
    and not exists (
      select 1 from public.freight_mail_messages m
      where m.company_id=c.id and m.purpose='开发客户'
    )
 ), candidate_contacts as materialized (
  select x.id,x.company_id,x.name,x.channel,x.value,x.status,x.email_allowed,x.mail_groups,x.mail_send_reviewed_at,
         lower(btrim(x.value)) as address
  from eligible_companies c
  join public.freight_contacts x on x.company_id=c.id
  where x.channel='邮箱' and public.freight_mail_contact_ready(x.status,x.email_allowed,x.mail_send_reviewed_at) and btrim(x.value)<>''
 ), candidate_emails as (
  select coalesce(array_agg(distinct address),'{}'::text[]) addresses from candidate_contacts
 ), blocked_addresses as materialized (
  -- Test the page's address set as one batch, rather than issuing a lookup
  -- per contact (RLS can prevent the planner from pushing a correlated filter).
  select lower(btrim(b.value)) as address
  from public.freight_contacts b
  where b.channel='邮箱' and b.email_allowed=false
    and lower(btrim(b.value))=any((select addresses from candidate_emails)::text[])
  union
  select lower(btrim(m.recipient)) as address
  from public.freight_mail_messages m
  where (m.purpose='开发客户' or (m.purpose<>'测试' and m.status='sent') or m.status in ('scheduled','sending','unknown'))
    and lower(btrim(m.recipient))=any((select addresses from candidate_emails)::text[])
 ), eligible_contacts as materialized (
  select c.id,c.company_id,c.name,c.channel,c.value,c.status,c.email_allowed,c.mail_groups,c.mail_send_reviewed_at
  from candidate_contacts c
  where not exists(select 1 from blocked_addresses b where b.address=c.address)
 )
 select jsonb_build_object(
  'scanned',(select count(*) from day_companies),
  'next_after',(select case when count(*)=200 then max(id) end from day_companies),
  'companies',coalesce((select jsonb_agg(to_jsonb(c) order by c.id) from eligible_companies c
      where exists(select 1 from eligible_contacts x where x.company_id=c.id)),'[]'::jsonb),
  'contacts',coalesce((select jsonb_agg(to_jsonb(x) order by x.id) from eligible_contacts x),'[]'::jsonb)
 ) into result;
 return result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.freight_mail_directory_batch(p_kind text, p_after text DEFAULT ''::text, p_pages integer DEFAULT 4)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare
 cursor_id text := coalesce(p_after, '');
 records jsonb := '[]'::jsonb;
 chunk jsonb;
 count_rows integer;
begin
 if p_kind is null or p_kind not in ('companies','contacts') then
   raise exception 'invalid directory kind' using errcode = '22023';
 end if;
 for i in 1..least(4,greatest(1,coalesce(p_pages,4))) loop
   if p_kind = 'companies' then
     select coalesce(jsonb_agg(to_jsonb(p) order by p.id),'[]'::jsonb) into chunk from public.freight_mail_companies_after(cursor_id,1000) p;
   else
     select coalesce(jsonb_agg(to_jsonb(p)||jsonb_build_object('mail_send_reviewed_at',c.mail_send_reviewed_at,'mail_dns_result',c.mail_dns_result) order by p.id),'[]'::jsonb) into chunk
     from public.freight_mail_contacts_after(cursor_id,1000) p left join public.freight_contacts c on c.id=p.id;
   end if;
   count_rows := jsonb_array_length(chunk);
   records := records || chunk;
   if count_rows < 1000 then return jsonb_build_object('rows',records,'done',true); end if;
   cursor_id := (chunk -> (count_rows - 1)) ->> 'id';
 end loop;
 return jsonb_build_object('rows',records,'done',false);
end;
$function$;

CREATE OR REPLACE FUNCTION public.freight_mail_prepare_batch(p_ids uuid[], p_scheduled_at timestamp with time zone)
 RETURNS TABLE(id uuid, status text, scheduled_at timestamp with time zone, error text)
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
 if auth.uid() is null or not exists(select 1 from public.freight_mail_access a where a.user_id=auth.uid()) then raise exception '账号未获邮件系统权限。'; end if;
 if coalesce(array_length(p_ids,1),0) not between 1 and 1000 or array_position(p_ids,null) is not null then raise exception '批次需包含1至1000个草稿编号。'; end if;
 if p_scheduled_at is null or p_scheduled_at<=clock_timestamp()+interval '30 seconds' then raise exception '请选择未来的发送时间。'; end if;
 return query
 with inputs as(select x.value as mail_id,min(x.ordinality) as position from unnest(p_ids) with ordinality x(value,ordinality) group by x.value),
 updated as(
  update public.freight_mail_messages m set status='scheduled',scheduled_at=p_scheduled_at,owner_id=auth.uid(),error=null
  from inputs i,public.freight_contacts c
  where m.id=i.mail_id and m.status='draft' and c.id=m.contact_id and c.company_id=m.company_id
  and c.channel='邮箱' and public.freight_mail_contact_ready(c.status,c.email_allowed,c.mail_send_reviewed_at)
  and lower(btrim(c.value))=lower(btrim(m.recipient))
  and m.recipient ~ '^[A-Za-z0-9.!#$%&''*+/=?^_`{|}~-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$'
  and length(m.recipient)<=254 and m.purpose in('维护客户','开发客户')
  and m.subject !~ E'[\r\n]' and m.subject !~ '\{\{[^}]+\}\}' and m.body !~ '\{\{[^}]+\}\}'
  and not exists(select 1 from public.freight_contacts b where b.channel='邮箱' and b.email_allowed=false and lower(btrim(b.value))=lower(btrim(m.recipient)))
  returning m.id as mail_id
 )
 select i.mail_id,case when u.mail_id is not null then 'scheduled' else 'draft' end,
 case when u.mail_id is not null then p_scheduled_at else null::timestamptz end,
 case when u.mail_id is null then '草稿不可发送：请核对草稿状态、邮箱地址和发送许可。' else null::text end
 from inputs i left join updated u on u.mail_id=i.mail_id order by i.position;
end;$function$;

CREATE OR REPLACE FUNCTION mail_private.worker(p_secret text, p_action text, p_id uuid, p_result jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare m public.freight_mail_messages; cap integer; resume_at timestamptz; begin
 if not exists(select 1 from mail_private.worker_credentials where id=1 and secret_hash=pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(p_secret,'UTF8')),'hex')) then raise exception 'Invalid worker credential'; end if;
 if auth.uid() is not null and not exists(select 1 from public.freight_mail_access where user_id=auth.uid()) then raise exception 'Invalid caller'; end if;
 select * into m from public.freight_mail_messages where id=p_id for update;
 if m.id is null then return '{}'::jsonb; end if;
 if p_action='begin_smtp' then
  if m.status='sending' and m.send_stage='preparing' and m.attempt_id::text=p_result->>'attempt_id' then
   update public.freight_mail_messages set send_stage='submitting' where id=p_id;
   return jsonb_build_object('allowed',true);
  end if;
  return '{}'::jsonb;
 end if;
 if p_action='finish' then
  if m.attempt_id is not null and m.attempt_id::text is distinct from (p_result->>'attempt_id') then return '{}'::jsonb; end if;
  if m.status<>'sending' then return '{}'::jsonb; end if;
  if p_result->>'status' is null or p_result->>'status' not in ('sent','failed','unknown') then raise exception 'Invalid result'; end if;
  update public.freight_mail_messages set send_stage=case when p_result->>'status'='sent' then 'accepted' else m.send_stage end,status=p_result->>'status',error=left(p_result->>'error',2000),message_id=left(p_result->>'message_id',500),sent_at=case when p_result->>'status'='sent' then now() else null end where id=p_id and status='sending';
  return jsonb_build_object('finished',true);
 end if;
 if p_action is null or p_action not in ('get','claim') then raise exception 'Invalid action'; end if;
 if p_action='get' and m.status='sending' then
  if m.send_stage='preparing' and m.attempt_id is not null and m.send_started_at<now()-interval '10 minutes' then
   update public.freight_mail_messages set status='scheduled',attempt_id=null,send_stage=null,send_started_at=null where id=p_id returning * into m;
   return jsonb_build_object('row',to_jsonb(m));
  end if;
  if m.send_started_at<now()-interval '10 minutes' then update public.freight_mail_messages set status='unknown',error='后台发送结果未确认，请核查飞书邮件后处理' where id=p_id and status='sending';return '{}'::jsonb; end if;
  return jsonb_build_object('in_progress_until',m.send_started_at+interval '10 minutes');
 end if;
 if m.status<>'scheduled' then return '{}'::jsonb; end if;
 if not exists(select 1 from public.freight_mail_access where user_id=m.owner_id) then
  update public.freight_mail_messages set status='failed',error='确认定时发送的账号权限已失效' where id=p_id and status='scheduled';return '{}'::jsonb;
 end if;
 if p_action='get' then return jsonb_build_object('row',to_jsonb(m)); end if;
 perform pg_advisory_xact_lock(72744001);
 if m.scheduled_at>now() then return jsonb_build_object('not_due',m.scheduled_at); end if;
 if m.purpose='测试' then
  if lower(m.recipient)<>'benjamin@eurasiago.com' then raise exception 'Invalid test recipient'; end if;
 elsif not exists(select 1 from public.freight_contacts c where c.id=m.contact_id and c.company_id=m.company_id and c.channel='邮箱' and public.freight_mail_contact_ready(c.status,c.email_allowed,c.mail_send_reviewed_at) and lower(trim(c.value))=lower(m.recipient))
 or exists(select 1 from public.freight_contacts c where c.channel='邮箱' and not c.email_allowed and lower(trim(c.value))=lower(m.recipient)) then
  update public.freight_mail_messages set status='failed',error='收件邮箱无效或不允许发送' where id=p_id and status='scheduled';return '{}'::jsonb;
 end if;
 resume_at:=mail_private.pause_until('benjamin@eurasiago.com');
 if resume_at is not null then
  return jsonb_build_object('deferred_until',resume_at);
 end if;
 -- Bound simultaneous claims while earlier submissions have no terminal event.
 if (select count(*) from public.freight_mail_messages where status='sending'
     and sender_address='benjamin@eurasiago.com' and send_started_at>=now()-interval '10 minutes')>=3 then
  return jsonb_build_object('deferred_until',now()+interval '1 minute');
 end if;
 select daily_limit into cap from public.freight_mail_rules where id=1;
 if (select count(*) from public.freight_mail_messages where status in ('sending','sent','unknown') and send_started_at >= (date_trunc('day',now() at time zone 'Asia/Shanghai') at time zone 'Asia/Shanghai')) >= cap then
 return jsonb_build_object('deferred_until',((date_trunc('day',now() at time zone 'Asia/Shanghai')+interval '1 day 1 minute') at time zone 'Asia/Shanghai')); end if;
 update public.freight_mail_messages set status='sending',sender_address='benjamin@eurasiago.com',attempt_id=case when p_result->>'protocol'='2' then gen_random_uuid() end,send_stage=case when p_result->>'protocol'='2' then 'preparing' end,send_started_at=now() where id=p_id and status='scheduled' and scheduled_at<=now() returning * into m;
 if m.id is null then return '{}'::jsonb; end if;
 return jsonb_build_object('row',to_jsonb(m));
end $function$;
