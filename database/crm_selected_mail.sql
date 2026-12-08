-- In-place composition in CRM. The function never writes or queues mail and
-- never returns contact/message rows belonging to other companies.
begin;
create function public.freight_crm_selected_mail(p_company_ids text[])
returns jsonb
language plpgsql stable security invoker set search_path='' set jit=off
as $$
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
  select x.id,x.company_id,x.name,x.channel,x.value,x.status,x.email_allowed,x.mail_groups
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
$$;
revoke all on function public.freight_crm_selected_mail(text[]) from public,anon;
grant execute on function public.freight_crm_selected_mail(text[]) to authenticated;
commit;
