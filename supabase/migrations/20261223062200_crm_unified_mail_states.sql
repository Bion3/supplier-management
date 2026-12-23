-- One computed classification; do not rewrite permissions, opt-outs, addresses, or send history.
-- The base eligibility remains separate from marketing consent and scheduling.
create or replace function public.freight_crm_mail_contact_states(p_ids text[] default null)
returns table(contact_id text,company_id text,mail_state text)
language sql stable security invoker set search_path='' set jit='off' as $fn$
 with scoped as materialized (
  select c.id,c.company_id,c.status,c.email_allowed,c.mail_send_reviewed_at,c.mail_dns_result,
   lower(btrim(c.value)) addr
  from public.freight_contacts c where c.channel='邮箱'
   and nullif(btrim(c.value),'') is not null and (p_ids is null or c.company_id=any(p_ids))
 ), addresses as materialized (select distinct addr from scoped),
 address_flags as materialized (
  select lower(btrim(c.value)) addr,
   bool_or(c.email_allowed=false) blocked,
   bool_or(c.email_allowed=true) allowed,
   bool_or(nullif(btrim(c.mail_stop_reason),'') is not null) explicit_stop,
   bool_or(c.status='失效' or c.mail_dns_result='invalid') invalid
  from public.freight_contacts c join addresses a on a.addr=lower(btrim(c.value))
  where c.channel='邮箱' group by 1
 )
 select s.id,s.company_id,case
  when a.explicit_stop then '停止联系'
  when length(s.addr)>254 or s.addr !~ '^[A-Za-z0-9.!#$%&''*+/=?^_`{|}~-]+@[A-Za-z0-9-]+([.][A-Za-z0-9-]+)+$'
    or s.status='失效' or s.mail_dns_result='invalid' or a.invalid then '邮箱异常'
  when a.blocked and a.allowed then '停止联系'
  when public.freight_mail_contact_ready(s.status,s.email_allowed,s.mail_send_reviewed_at) and not coalesce(a.blocked,false) then '可联系'
  else '待确认' end
 from scoped s join address_flags a on a.addr=s.addr
$fn$;

create or replace function public.freight_crm_mail_company_states(p_ids text[] default null)
returns table(company_id text,mail_state text)
language sql stable security invoker set search_path='' set jit='off' as $fn$
 with flags as materialized (
  select c.company_id,count(*) n,
    bool_or(c.mail_state='可联系') ready,
    bool_or(c.mail_state='待确认') pending,
    bool_or(c.mail_state='停止联系') stopped
  from public.freight_crm_mail_contact_states(p_ids) c group by c.company_id
 )
 select f.id,case
  when coalesce(a.n,0)=0 then '无邮箱'
  when f.development_stage='暂不开发' or f.id~*'^CO-[a-f0-9]{20}$'
    or exists(select 1 from jsonb_array_elements(coalesce(f.source_refs,'[]'::jsonb)) q
              where q->>'source'='landbridge' or q#>>'{}' like 'LANDBRIDGE-%') then '暂不开发'
  when a.ready then '可联系'
  when a.pending then '待确认'
  when a.stopped then '停止联系'
  else '邮箱异常' end
 from public.freight_companies f left join flags a on a.company_id=f.id
 where p_ids is null or f.id=any(p_ids)
$fn$;

revoke all on function public.freight_crm_mail_contact_states(text[]),public.freight_crm_mail_company_states(text[]) from public,anon;
grant execute on function public.freight_crm_mail_contact_states(text[]),public.freight_crm_mail_company_states(text[]) to authenticated,service_role;

-- Add the computed classification to existing pagination/selection, without altering existing filters.
do $mail_state_patch$
declare body text; anchor text := E'\nbegin\n';
begin
 body:=pg_get_functiondef('public.freight_crm_page(jsonb,integer,integer,text,text[])'::regprocedure);
 if position('p_filters->>''mail_state''' in body)>0 then return; end if;
 if length(body)-length(replace(body,anchor,''))<>length(anchor)
    or position('verified_filter' in body)=0 then
   raise exception 'Unexpected freight_crm_page definition; review migration';
 end if;
 body:=replace(body,anchor,anchor||$hook$
 if p_mode in ('page','ids') and coalesce(p_filters->>'mail_state','')<>'' then
   if p_filters->>'mail_state' not in ('可联系','待确认','邮箱异常','停止联系','暂不开发','无邮箱') then
    raise exception '无效邮件状态筛选' using errcode='22023';
   end if;
   select coalesce(array_agg(s.company_id),'{}'::text[]) into p_ids
   from public.freight_crm_mail_company_states(p_ids) s
   where s.mail_state=p_filters->>'mail_state';
   p_filters:=p_filters-'mail_state';
 end if;
$hook$);
 -- Preserve historical month filters and add rolling calendar-day windows.
 if position('''7d''' in body)=0 then
  if position('mail_sent not in (''sent'',''1m'',''3m'',''6m'',''12m'')' in body)=0
    or position('sent_since timestamptz:=((now() at time zone ''Asia/Shanghai'')-make_interval(months=>sent_months)) at time zone ''Asia/Shanghai'';' in body)=0 then
   raise exception 'Unexpected sent-date filter definition';
  end if;
  body:=replace(body,'mail_sent not in (''sent'',''1m'',''3m'',''6m'',''12m'')','mail_sent not in (''sent'',''7d'',''14d'',''1m'',''3m'',''6m'',''12m'')');
  body:=replace(body,'sent_since timestamptz:=((now() at time zone ''Asia/Shanghai'')-make_interval(months=>sent_months)) at time zone ''Asia/Shanghai'';',
   'sent_since timestamptz:=case mail_sent when ''7d'' then now()-interval ''7 days'' when ''14d'' then now()-interval ''14 days'' else ((now() at time zone ''Asia/Shanghai'')-make_interval(months=>sent_months)) at time zone ''Asia/Shanghai'' end;');
 end if;
 execute body;
end
$mail_state_patch$;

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
 ), contact_state as materialized (
   select * from public.freight_crm_mail_company_states(array(select company->>'id' from companies))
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
    '_mail_contact_reason',coalesce(m.mail_state,'无邮箱'),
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
  'contacts',coalesce((select jsonb_agg(to_jsonb(x)||jsonb_build_object('_mail_state',m.mail_state) order by x.id) from scoped x left join public.freight_crm_mail_contact_states(p_company_ids) m on m.contact_id=x.id),'[]'::jsonb),
  'blocked',coalesce((select jsonb_agg(email order by email) from stopped),'[]'::jsonb),
  'states',coalesce((select jsonb_agg(to_jsonb(f) order by f.email) from flags f),'[]'::jsonb)
 ) into result;
 return result;
end;
$function$;

-- Reset a reviewed address to pending, without clearing explicit stops or invalid/bounce evidence.
create or replace function public.freight_crm_bulk_mail_pending(p_contacts jsonb,p_preview boolean default true)
returns jsonb language plpgsql security invoker set search_path='' as $fn$
declare report jsonb;
begin
 if auth.uid() is null or not exists(select 1 from public.freight_mail_access a where a.user_id=(select auth.uid())) then
  raise exception '无邮件工作台权限' using errcode='42501';
 end if;
 if p_preview is null or jsonb_typeof(p_contacts) is distinct from 'array' then raise exception '请选择邮箱'; end if;
 if jsonb_array_length(p_contacts) not between 1 and 200 then raise exception '每次最多操作 200 个邮箱'; end if;
 if not p_preview then
  perform 1 from public.freight_contacts c where c.channel='邮箱' and lower(btrim(c.value)) in (
   select lower(btrim(x.email)) from jsonb_to_recordset(p_contacts) x(id text,email text)
    join public.freight_contacts q on q.id=x.id and q.channel='邮箱' and lower(btrim(q.value))=lower(btrim(x.email))
  ) order by c.id for update of c;
 end if;
 with requested as materialized (
  select distinct lower(btrim(x.email)) email,x.id
  from jsonb_to_recordset(p_contacts) x(id text,email text)
  where length(x.id) between 1 and 150 and length(x.email) between 3 and 254
 ), scope as materialized (
  select r.email,bool_or(c.id is not null) found
  from requested r left join public.freight_contacts c
    on c.id=r.id and c.channel='邮箱' and lower(btrim(c.value))=r.email
  group by r.email
 ), checks as materialized (
  select s.email,case
   when not s.found then '记录已变化'
   when exists(select 1 from public.freight_contacts c where c.channel='邮箱' and lower(btrim(c.value))=s.email
      and (c.status='失效' or c.mail_dns_result='invalid' or nullif(btrim(c.mail_stop_reason),'') is not null)) then '停止联系或邮箱异常，保留原状态'
   when exists(select 1 from public.freight_mail_inbox i where i.bounce_recipient=s.email and i.mail_kind like 'bounce%') then '有退信，保留原状态'
   when not exists(select 1 from public.freight_contacts c where c.channel='邮箱' and lower(btrim(c.value))=s.email and c.email_allowed is distinct from false) then '状态已一致'
   else null end reason
  from scope s
 ), changed as (
  update public.freight_contacts c set email_allowed=false,mail_send_reviewed_at=null,updated_at=now()
  from checks r where not p_preview and r.reason is null and c.channel='邮箱' and lower(btrim(c.value))=r.email
   and c.email_allowed is distinct from false
   and c.status<>'失效' and c.mail_dns_result is distinct from 'invalid'
   and nullif(btrim(c.mail_stop_reason),'') is null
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
$fn$;
revoke all on function public.freight_crm_bulk_mail_pending(jsonb,boolean) from public,anon;
grant execute on function public.freight_crm_bulk_mail_pending(jsonb,boolean) to authenticated;

-- Existing allow/stop endpoint must not restore DNS-invalid addresses or overwrite an opt-out reason.
do $permission_patch$
declare body text; prior text;
begin
 body:=pg_get_functiondef('public.freight_crm_bulk_mail_permission(jsonb,boolean,text,boolean)'::regprocedure);
 if position('c.mail_dns_result=''invalid''' in body)=0 then
  prior:='c.status=''失效'' or nullif(btrim(c.mail_stop_reason),'''') is not null';
  if position(prior in body)=0 then raise exception 'Unexpected permission guard'; end if;
  body:=replace(body,prior,'c.status=''失效'' or c.mail_dns_result=''invalid'' or nullif(btrim(c.mail_stop_reason),'''') is not null');
  prior:='c.status<>''失效'' and nullif(btrim(c.mail_stop_reason),'''') is null';
  if position(prior in body)=0 then raise exception 'Unexpected permission update guard'; end if;
  body:=replace(body,prior,'c.status<>''失效'' and c.mail_dns_result is distinct from ''invalid'' and nullif(btrim(c.mail_stop_reason),'''') is null');
  prior:='mail_stop_reason=case when p_allowed then null else btrim(p_reason) end';
  if position(prior in body)=0 then raise exception 'Unexpected stop reason assignment'; end if;
  body:=replace(body,prior,'mail_stop_reason=case when p_allowed then null else coalesce(nullif(btrim(c.mail_stop_reason),''''),btrim(p_reason)) end');
  execute body;
 end if;
end
$permission_patch$;
