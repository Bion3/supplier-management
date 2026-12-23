-- Fix authenticated-role timeout: set-based address flags; no changes to permissions or data.
create or replace function public.freight_crm_mail_contact_states(p_ids text[] default null)
returns table(contact_id text,company_id text,mail_state text)
language sql stable security invoker set search_path='' set jit='off' set work_mem='16MB' as $fn$
 with scoped as materialized (
  select c.id,c.company_id,c.status,c.email_allowed,c.mail_send_reviewed_at,c.mail_dns_result,
   nullif(btrim(c.mail_stop_reason),'') is not null explicit_stop,
   lower(btrim(c.value)) addr
  from public.freight_contacts c where c.channel='邮箱'
   and nullif(btrim(c.value),'') is not null and (p_ids is null or c.company_id=any(p_ids))
 ), address_inputs as materialized (
  -- For full-library filters, scoped is already every email. Reuse it; do not
  -- probe the contacts table once for every distinct email under RLS.
  select addr,email_allowed,status,mail_dns_result,explicit_stop
   from scoped where p_ids is null
  union all
  -- For a small customer selection/page, load all matching normalized addresses
  -- through the existing email index, including other companies' duplicates.
  select lower(btrim(c.value)),c.email_allowed,c.status,c.mail_dns_result,
   nullif(btrim(c.mail_stop_reason),'') is not null
  from public.freight_contacts c where p_ids is not null and c.channel='邮箱'
   and lower(btrim(c.value))=any(array(select distinct addr from scoped))
 ), address_flags as materialized (
  select addr, bool_or(email_allowed=false) blocked,
   bool_or(email_allowed=true) allowed,
   bool_or(explicit_stop) explicit_stop,
   bool_or(status='失效' or mail_dns_result='invalid') invalid
  from address_inputs group by addr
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
