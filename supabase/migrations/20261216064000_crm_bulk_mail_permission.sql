-- Scoped, explicitly confirmed CRM permission updates. No data backfill.
create or replace function public.freight_crm_bulk_mail_permission(p_contacts jsonb,p_allowed boolean,p_reason text default null,p_preview boolean default true)
returns jsonb language plpgsql security invoker set search_path='' as $$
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
    bool_or(c.id is not null) as found,
    bool_or(coalesce(c.status='有效',false)) as verified
  from requested r left join public.freight_contacts c
    on c.id=r.id and c.channel='邮箱' and lower(btrim(c.value))=r.email
  group by r.email
 ), checks as materialized (
  select s.email, case
   when not s.found then '记录已变化'
   when p_allowed and (not s.verified or s.email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$') then '邮箱未核实或无效'
   when p_allowed and exists(select 1 from public.freight_contacts c where c.channel='邮箱' and lower(btrim(c.value))=s.email
     and (c.status='失效' or nullif(btrim(c.mail_stop_reason),'') is not null)) then '停发或失效，须单独复核'
   when p_allowed and exists(select 1 from public.freight_mail_inbox i where i.bounce_recipient=s.email and i.mail_kind like 'bounce%') then '有退信，须单独复核'
   when not exists(select 1 from public.freight_contacts c where c.channel='邮箱' and lower(btrim(c.value))=s.email
     and c.email_allowed is distinct from p_allowed) then '状态已一致'
   else null end as reason
  from scope s
 ), changed as (
  update public.freight_contacts c set email_allowed=p_allowed,
    mail_stop_reason=case when p_allowed then null else btrim(p_reason) end, updated_at=now()
  from checks r where not p_preview and r.reason is null and c.channel='邮箱' and lower(btrim(c.value))=r.email
   and c.email_allowed is distinct from p_allowed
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
$$;
revoke all on function public.freight_crm_bulk_mail_permission(jsonb,boolean,text,boolean) from public,anon;
grant execute on function public.freight_crm_bulk_mail_permission(jsonb,boolean,text,boolean) to authenticated;
