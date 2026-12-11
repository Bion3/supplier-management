alter table public.freight_mail_messages add column if not exists attempt_id uuid, add column if not exists send_stage text, add column if not exists sender_address text;
create table if not exists mail_private.delivery_reviews (
 id bigint generated always as identity primary key, message_id uuid not null, attempt_id uuid, prior_status text not null,
 decision text not null, reason text not null, reviewed_by uuid not null, reviewed_at timestamptz not null default now(), prior_started_at timestamptz
);
CREATE OR REPLACE FUNCTION mail_private.worker(p_secret text, p_action text, p_id uuid, p_result jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare m public.freight_mail_messages; cap integer; begin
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
 elsif not exists(select 1 from public.freight_contacts c where c.id=m.contact_id and c.company_id=m.company_id and c.channel='邮箱' and c.status='有效' and c.email_allowed and lower(trim(c.value))=lower(m.recipient))
 or exists(select 1 from public.freight_contacts c where c.channel='邮箱' and not c.email_allowed and lower(trim(c.value))=lower(m.recipient)) then
  update public.freight_mail_messages set status='failed',error='收件邮箱未核实或已停止联系' where id=p_id and status='scheduled';return '{}'::jsonb;
 end if;
 select daily_limit into cap from public.freight_mail_rules where id=1;
 if (select count(*) from public.freight_mail_messages where status in ('sending','sent','unknown') and send_started_at >= (date_trunc('day',now() at time zone 'Asia/Shanghai') at time zone 'Asia/Shanghai')) >= cap then
 return jsonb_build_object('deferred_until',((date_trunc('day',now() at time zone 'Asia/Shanghai')+interval '1 day 1 minute') at time zone 'Asia/Shanghai')); end if;
 update public.freight_mail_messages set status='sending',sender_address='benjamin@eurasiago.com',attempt_id=case when p_result->>'protocol'='2' then gen_random_uuid() end,send_stage=case when p_result->>'protocol'='2' then 'preparing' end,send_started_at=now() where id=p_id and status='scheduled' and scheduled_at<=now() returning * into m;
 if m.id is null then return '{}'::jsonb; end if;
 return jsonb_build_object('row',to_jsonb(m));
end $function$
;
create or replace function public.freight_mail_review(p_id uuid,p_attempt uuid,p_started timestamptz,p_decision text,p_reason text)
returns void language plpgsql security definer set search_path='' as $review$
declare m public.freight_mail_messages;
begin
 if auth.uid() is null or not exists(select 1 from public.freight_mail_access where user_id=auth.uid()) then raise exception '未获邮件核对权限'; end if;
 if p_reason is null or length(trim(p_reason)) not between 2 and 500 or p_decision is null or p_decision not in ('confirmed_sent','confirmed_unsent','prepare_failed') then raise exception '请填写核对依据'; end if;
 select * into m from public.freight_mail_messages where id=p_id for update;
 if m.id is null or m.attempt_id is distinct from p_attempt or m.send_started_at is distinct from p_started then raise exception '记录已变化，请刷新'; end if;
 if p_decision='prepare_failed' then
  if m.status<>'failed' or not coalesce(m.send_stage='preparing' or m.error='正文图片无法读取，请核对图片后重新建立草稿。',false) then raise exception '不能确认提交前失败'; end if;
 elsif m.status<>'unknown' then raise exception '仅可核对结果未知的邮件'; end if;
 insert into mail_private.delivery_reviews(message_id,attempt_id,prior_status,decision,reason,reviewed_by,prior_started_at)
 values(m.id,m.attempt_id,m.status,p_decision,trim(p_reason),auth.uid(),m.send_started_at);
 if p_decision='confirmed_sent' then
  update public.freight_mail_messages set status='sent',send_stage='reviewed_sent',error=null where id=p_id;
 else
  update public.freight_mail_messages set status='draft',scheduled_at=null,send_started_at=null,sent_at=null,message_id=null,attempt_id=null,send_stage=null,error=null where id=p_id;
 end if;
end $review$;
revoke all on function public.freight_mail_review(uuid,uuid,timestamptz,text,text) from public,anon;
grant execute on function public.freight_mail_review(uuid,uuid,timestamptz,text,text) to authenticated;
notify pgrst,'reload schema';
create table mail_private.delivery_attempt_events (
 event_id bigint generated always as identity primary key, message_id uuid not null, attempt_id uuid not null,
 stage text, status text not null, sender_address text, recorded_at timestamptz not null default clock_timestamp()
);
create index delivery_attempt_events_message_idx on mail_private.delivery_attempt_events(message_id, event_id);
create function mail_private.record_delivery_attempt() returns trigger language plpgsql security definer set search_path='' as $log$
begin
 if new.status='sending' and old.status='draft' then
  new.attempt_id:=gen_random_uuid();
  new.sender_address:='benjamin@eurasiago.com';
  new.send_stage:='submitting';
 end if;
 if new.status='sent' and old.status='sending' then new.send_stage:='accepted'; end if;
 if new.attempt_id is not null and (new.status,new.send_stage,new.attempt_id) is distinct from (old.status,old.send_stage,old.attempt_id) then
  insert into mail_private.delivery_attempt_events(message_id,attempt_id,stage,status,sender_address)
  values(new.id,new.attempt_id,new.send_stage,new.status,new.sender_address);
 end if;
 return new;
end $log$;
create trigger record_delivery_attempt before update on public.freight_mail_messages for each row execute function mail_private.record_delivery_attempt();