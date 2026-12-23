-- Bounded batch update: normalized address lookup once, set-based safeguards,
-- then update matching primary keys. Retain existing RLS, mail access and RPCs.
create or replace function public.freight_crm_mail_status_change(
 p_contacts jsonb,p_mode text,p_reason text default null,p_preview boolean default true
) returns jsonb
language plpgsql security invoker
set search_path='' set jit='off' set work_mem='16MB' set enable_nestloop='off'
as $fn$
declare report jsonb; valid_emails text[];
begin
 if auth.uid() is null or not exists(select 1 from public.freight_mail_access a where a.user_id=(select auth.uid())) then
  raise exception '无邮件工作台权限' using errcode='42501';
 end if;
 if p_preview is null or p_mode is null or p_mode not in ('allow','stop','pending') then raise exception '请选择邮件联系状态'; end if;
 if jsonb_typeof(p_contacts) is distinct from 'array' then raise exception '请选择邮箱'; end if;
 if jsonb_array_length(p_contacts) not between 1 and 200 then raise exception '每次最多操作 200 个邮箱'; end if;
 if p_mode='stop' and (nullif(btrim(p_reason),'') is null or length(btrim(p_reason))>500) then
  raise exception '请填写停发原因（最多 500 字）';
 end if;

 -- Verify every requested address against its contact ID. Lock all matching
 -- address rows in stable primary-key order, not all rows in the library.
 if not p_preview then
  select coalesce(array_agg(distinct lower(btrim(x.email))),'{}'::text[]) into valid_emails
  from jsonb_to_recordset(p_contacts) x(id text,email text)
  join public.freight_contacts q on q.id=x.id and q.channel='邮箱' and lower(btrim(q.value))=lower(btrim(x.email))
  where length(x.id) between 1 and 150 and length(x.email) between 3 and 254;
  perform 1 from public.freight_contacts c
  where c.channel='邮箱' and lower(btrim(c.value))=any(valid_emails)
  order by c.id for update of c;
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
 ), address_rows as materialized (
  select c.id,lower(btrim(c.value)) email,c.status,c.email_allowed,
   c.mail_dns_result,c.mail_send_reviewed_at,c.mail_stop_reason,
   case p_mode
    when 'allow' then c.email_allowed is distinct from true or c.mail_send_reviewed_at is null
    when 'pending' then c.email_allowed is distinct from false
    else c.email_allowed is distinct from false or nullif(btrim(c.mail_stop_reason),'') is null
   end needs_change
  from public.freight_contacts c
  where c.channel='邮箱' and lower(btrim(c.value))=any(array(select email from scope where scope.found))
 ), flags as materialized (
  select email,bool_or(status='失效' or mail_dns_result='invalid' or nullif(btrim(mail_stop_reason),'') is not null) protected,
   bool_or(needs_change) needs_change
  from address_rows group by email
 ), bounced as materialized (
  select distinct i.bounce_recipient email from public.freight_mail_inbox i
   where p_mode<>'stop' and i.mail_kind like 'bounce%' and i.bounce_recipient=any(array(select email from scope where scope.found))
  union
  select distinct lower(btrim(m.recipient)) email from public.freight_mail_messages m
   where p_mode<>'stop' and (m.reply_status='拒绝联系' or m.delivery_status in ('bounce_invalid','bounce_dns'))
    and lower(btrim(m.recipient))=any(array(select email from scope where scope.found))
 ), checks as materialized (
  select s.email,case
   when not s.found then '记录已变化'
   when p_mode='allow' and s.email !~ '^[A-Za-z0-9.!#$%&''*+/=?^_`{|}~-]+@[A-Za-z0-9-]+([.][A-Za-z0-9-]+)+$' then '邮箱格式无效'
   when p_mode<>'stop' and f.protected then '停发或失效，须单独复核'
   when p_mode<>'stop' and b.email is not null then '有退信或拒绝联系，须单独复核'
   when not coalesce(f.needs_change,false) then '状态已一致'
   else null end reason
  from scope s left join flags f on f.email=s.email left join bounced b on b.email=s.email
 ), targets as materialized (
  select a.id,a.email from address_rows a join checks r on r.email=a.email
  where not p_preview and r.reason is null and a.needs_change
 ), changed as (
  update public.freight_contacts c set
   email_allowed=(p_mode='allow'),
   mail_send_reviewed_at=case when p_mode='allow' then now() else null end,
   mail_stop_reason=case when p_mode='stop' then coalesce(nullif(btrim(c.mail_stop_reason),''),btrim(p_reason)) else null end,
   updated_at=now()
  from targets r
  where c.id=r.id and c.channel='邮箱' and lower(btrim(c.value))=r.email
   and (p_mode='stop' or (c.status<>'失效' and c.mail_dns_result is distinct from 'invalid' and nullif(btrim(c.mail_stop_reason),'') is null))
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
revoke all on function public.freight_crm_mail_status_change(jsonb,text,text,boolean) from public,anon;
grant execute on function public.freight_crm_mail_status_change(jsonb,text,text,boolean) to authenticated;

-- Keep the existing frontend and single-contact RPC signatures unchanged.
create or replace function public.freight_crm_bulk_mail_permission(
 p_contacts jsonb,p_allowed boolean,p_reason text default null,p_preview boolean default true
) returns jsonb language plpgsql security invoker set search_path='' as $fn$
begin
 if p_allowed is null then raise exception '请选择邮件联系状态'; end if;
 return public.freight_crm_mail_status_change(p_contacts,case when p_allowed then 'allow' else 'stop' end,p_reason,p_preview);
end;
$fn$;

create or replace function public.freight_crm_bulk_mail_pending(
 p_contacts jsonb,p_preview boolean default true
) returns jsonb language sql security invoker set search_path='' as $fn$
 select public.freight_crm_mail_status_change(p_contacts,'pending',null,p_preview)
$fn$;
