-- Serialize manual claims with weekly dispatch and the automatic worker claim.
create function mail_private.guard_manual_outreach() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.purpose='测试' or new.status not in ('scheduled','sending','sent','unknown') then return new; end if;
 if tg_op='UPDATE' and (old.status=new.status or old.status='sending' and new.status in ('sent','unknown')) then return new; end if;
 -- Weekly dispatch inserts scheduled messages before registering their IDs.
 if tg_op='INSERT' and new.status='scheduled' then return new; end if;
 if exists(select from mail_private.marketing_drafts where message_id=new.id) then return new; end if;
 perform pg_advisory_xact_lock(72744002);
 if new.purpose='开发客户' and new.status in ('scheduled','sending') and exists(
  select from mail_private.marketing_drafts d join public.freight_mail_messages m on m.id=d.message_id
  where (d.company_id=new.company_id or d.contact_id=new.contact_id or d.recipient=lower(trim(new.recipient)))
   and (m.status in ('sending','unknown') or
    (m.status='sent' and coalesce(m.sent_at,m.send_started_at,m.created_at)>now()-interval '30 days'))
 ) then raise exception '自动营销正在发送、结果待核实或30天内已发送，已阻止重复开发信'; end if;
 -- A concurrently locked worker rechecks contact history after taking the same lock.
 update public.freight_mail_messages set status='failed',error='手动邮件优先，自动营销已取消'
 where id in (
  select m.id from mail_private.marketing_drafts d join public.freight_mail_messages m on m.id=d.message_id
  where m.status='scheduled' and (d.company_id=new.company_id or d.contact_id=new.contact_id
   or d.recipient=lower(trim(new.recipient))) for update of m skip locked
 );
 return new;
end $$;
revoke execute on function mail_private.guard_manual_outreach() from public,anon,authenticated;
create trigger guard_manual_outreach before insert or update of status on public.freight_mail_messages
 for each row execute function mail_private.guard_manual_outreach();

create or replace function mail_private.marketing_check(x mail_private.marketing_members, skip_id uuid default null)
returns text language sql stable set search_path='' as $$
 select case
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
