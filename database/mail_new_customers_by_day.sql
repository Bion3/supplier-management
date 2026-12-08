-- Additive read-only API for the quick recipient workflow. No table data,
-- grants on tables, or mail queues are changed.
begin;
set local lock_timeout='2s';
set local statement_timeout='20s';
create index if not exists freight_contacts_stopped_email_idx
 on public.freight_contacts (lower(btrim(value)))
 where channel='邮箱' and email_allowed=false;
create index if not exists freight_mail_messages_recipient_history_idx
 on public.freight_mail_messages (lower(btrim(recipient)))
 where purpose='开发客户' or (purpose<>'测试' and status='sent') or status in ('scheduled','sending','unknown');

create function public.freight_mail_new_customers_by_day(p_day date,p_after text default '')
returns jsonb
language plpgsql stable security invoker set search_path='' set jit=off
as $$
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
  select x.id,x.company_id,x.name,x.channel,x.value,x.status,x.email_allowed,x.mail_groups,
         lower(btrim(x.value)) as address
  from eligible_companies c
  join public.freight_contacts x on x.company_id=c.id
  where x.channel='邮箱' and x.status='有效' and x.email_allowed is true and btrim(x.value)<>''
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
  select c.id,c.company_id,c.name,c.channel,c.value,c.status,c.email_allowed,c.mail_groups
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
$$;
revoke all on function public.freight_mail_new_customers_by_day(date,text) from public,anon;
grant execute on function public.freight_mail_new_customers_by_day(date,text) to authenticated;
commit;
