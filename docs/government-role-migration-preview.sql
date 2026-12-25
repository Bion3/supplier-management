-- DRAFT: role-specific defaults and a hard automated-marketing exclusion.
-- Apply only with approved release after reviewing the installed function definition.
-- No data changes, no mail dispatch, no changes to any existing contact permission.
-- The CRM uses its existing role equality filter; no new table or RLS policy.

create or replace function mail_private.marketing_check(x mail_private.marketing_members, skip_id uuid default null)
returns text language sql stable set search_path='' as $$
 select case
 when exists(select from public.freight_companies c where c.id=x.company_id and c.role='政企')
 then '政企档案，不纳入自动营销'
 when not exists(select from public.freight_companies c where c.id=x.company_id
  and c.status is distinct from '流失' and c.development_stage is distinct from '暂不开发'
  and case x.lane when '欧洲' then c.region in ('德国','波兰','荷兰','法国','意大利','比利时','西班牙','英国','捷克','奥地利','瑞士','瑞典','丹麦')
  else c.region in ('哈萨克斯坦','乌兹别克斯坦','吉尔吉斯斯坦','塔吉克斯坦','土库曼斯坦') end)
 then '区域不匹配或需合规审核'
 when not exists(select from public.freight_contacts c where c.id=x.contact_id and c.company_id=x.company_id
  and c.channel='邮箱' and lower(trim(c.value))=x.recipient and c.email_allowed and c.status='有效'
  and public.freight_mail_contact_ready(c.status,c.email_allowed,c.mail_send_reviewed_at))
 or exists(select from public.freight_contacts c where c.channel='邮箱' and lower(trim(c.value))=x.recipient and not c.email_allowed)
 then '邮箱变更、未核验或停发'
 when exists(select from public.freight_mail_inbox i where i.company_id=x.company_id or i.contact_id=x.contact_id
  or lower(trim(i.from_email))=x.recipient or lower(trim(i.bounce_recipient))=x.recipient)
 then '有来信或退信，转人工'
 when exists(select from public.freight_mail_messages m where m.id is distinct from skip_id
  and (m.company_id=x.company_id or m.contact_id=x.contact_id or lower(trim(m.recipient))=x.recipient)
  and (m.status in ('scheduled','sending','unknown') or m.delivery_status like 'bounce%' or m.reply_status<>'待回复'
   or (m.purpose<>'测试' and (m.status='draft' or (m.status='failed' and m.error is distinct from '手动邮件优先，自动营销已取消') or coalesce(m.sent_at,m.send_started_at,m.created_at)>now()-interval '30 days'))))
 then '同一企业、联系人或邮箱已有任务、回复、异常或30天内联系过（含手动邮件）'
 end
$$;

-- Contacts added to a 政企 archive must not inherit the general send-permission default.
-- A later deliberate user decision may enable a direct contact, but the role
-- remains excluded from automated marketing by marketing_check.
create or replace function public.freight_government_contact_default()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if new.channel='邮箱' and exists(
   select from public.freight_companies c where c.id=new.company_id and c.role='政企'
 ) then
  new.email_allowed:=false;
  new.mail_send_reviewed_at:=null;
 end if;
 return new;
end $$;
revoke all on function public.freight_government_contact_default() from public,anon,authenticated;
drop trigger if exists freight_government_contact_default on public.freight_contacts;
create trigger freight_government_contact_default before insert on public.freight_contacts
 for each row execute function public.freight_government_contact_default();
