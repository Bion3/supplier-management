create table mail_private.outreach_holds(
 id uuid primary key default gen_random_uuid(), started_at timestamptz not null default clock_timestamp(),
 reason text not null, released_at timestamptz, released_by uuid
);
revoke all on mail_private.outreach_holds from public,anon,authenticated;
create unique index one_outreach_hold on mail_private.outreach_holds ((true)) where released_at is null;
create trigger crm_business_audit after insert or update on mail_private.outreach_holds
 for each row execute function audit_private.capture_business_change('邮件','id','','','started_at,reason,released_at,released_by');

create function mail_private.hold_outreach(why text) returns void
language plpgsql security definer set search_path='' as $$
begin
 perform pg_advisory_xact_lock(72744002);
 insert into mail_private.outreach_holds(reason) values(why) on conflict do nothing;
 update mail_private.marketing_members set enabled_by=null where enabled_by is not null;
 update public.freight_mail_messages set status='draft',scheduled_at=null,error='退信保护暂停，请人工复核'
 where purpose='开发客户' and status='scheduled';
end $$;
revoke all on function mail_private.hold_outreach(text) from public,anon,authenticated;

create function mail_private.check_outreach_hold() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.purpose<>'开发客户' or new.status not in ('scheduled','sending') then return new; end if;
 if tg_op='UPDATE' and old.status=new.status then return new; end if;
 perform pg_advisory_xact_lock(72744002);
 if exists(select from mail_private.outreach_holds where released_at is null) then
  raise exception '退信保护已暂停开发信，请先核实发信信誉和退信记录';
 end if;
 return new;
end $$;
create trigger check_outreach_hold before insert or update of status on public.freight_mail_messages
 for each row execute function mail_private.check_outreach_hold();

create function mail_private.on_outreach_bounce() returns trigger
language plpgsql security definer set search_path='' as $$
declare affected integer;
begin
 if new.from_email is distinct from 'mailer-daemon@feishu.cn' or new.mail_kind not like 'bounce_%'
  or new.bounce_recipient is null or new.received_at<now()-interval '24 hours'
  or new.received_at>now()+interval '5 minutes' then return new; end if;
 perform pg_advisory_xact_lock(72744002);
 if new.received_at<=coalesce((select max(released_at) from mail_private.outreach_holds),'-infinity'::timestamptz)
  or not exists(select from public.freight_mail_messages m where m.status='sent'
   and lower(trim(m.recipient))=lower(trim(new.bounce_recipient))
   and m.sent_at between new.received_at-interval '7 days' and new.received_at
   and position(m.subject in new.body_text)>0) then return new; end if;
 if new.bounce_reason ~* '(ip (address )?is (block listed|blacklisted|blocked)|blocked sending ip|sending ip .*blacklist|发信IP被封)' then
  perform mail_private.hold_outreach('收件方明确拒绝发信 IP');
  return new;
 end if;
 -- Count distinct recipients by event time, including out-of-order delivery reports.
 with notices as (
  select lower(trim(i.bounce_recipient)) addr,i.received_at t
  from public.freight_mail_inbox i where i.from_email='mailer-daemon@feishu.cn'
   and i.mail_kind like 'bounce_%' and i.received_at between new.received_at-interval '30 minutes' and new.received_at+interval '30 minutes'
   and i.received_at>coalesce((select max(released_at) from mail_private.outreach_holds),'-infinity'::timestamptz)
   and exists(select from public.freight_mail_messages m where m.status='sent' and m.purpose='开发客户'
    and lower(trim(m.recipient))=lower(trim(i.bounce_recipient))
    and m.sent_at between i.received_at-interval '7 days' and i.received_at and position(m.subject in i.body_text)>0)
 )
 select max(n) into affected from (select count(distinct b.addr) n from notices a join notices b
  on b.t between a.t and a.t+interval '30 minutes' group by a.t) bursts;
 if affected>=3 then perform mail_private.hold_outreach('30 分钟内至少 3 个不同地址退信'); end if;
 return new;
end $$;
create trigger check_outreach_bounces after insert on public.freight_mail_inbox
 for each row execute function mail_private.on_outreach_bounce();

create function public.freight_outreach_hold(p_release uuid default null) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 if not exists(select from public.freight_mail_access where user_id=auth.uid()) then raise exception '无邮件权限'; end if;
 if p_release is not null then
  perform pg_advisory_xact_lock(72744002);
  if not mail_private.inbox_marketing_ready() then raise exception '收信未就绪，暂不能解除保护'; end if;
  update mail_private.outreach_holds set released_at=clock_timestamp(),released_by=auth.uid()
   where id=p_release and released_at is null;
 end if;
 return coalesce((select jsonb_build_object('id',id,'reason',reason,'since',started_at)
  from mail_private.outreach_holds where released_at is null),'{}'::jsonb);
end $$;
revoke all on function public.freight_outreach_hold(uuid) from public,anon;
grant execute on function public.freight_outreach_hold(uuid) to authenticated;

create function mail_private.block_held_enrollment() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.enabled_by is not null then
  perform pg_advisory_xact_lock(72744002);
  if exists(select from mail_private.outreach_holds where released_at is null) then
   raise exception '退信保护期间不能开启自动营销';
  end if;
 end if;
 return new;
end $$;
create trigger block_held_enrollment before insert or update of enabled_by on mail_private.marketing_members
 for each row execute function mail_private.block_held_enrollment();
