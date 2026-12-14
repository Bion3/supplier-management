-- Require the reviewed worker revision. Abort if production has changed.
do $check$
begin
 if md5((select prosrc from pg_proc where oid='mail_private.worker(text,text,uuid,jsonb)'::regprocedure)) is distinct from '5d2c67db811f54a552d157ec46081a8a' then
  raise exception 'Review current mail worker before applying the queue guard';
 end if;
end $check$;

create index if not exists delivery_terminal_events_idx on mail_private.delivery_attempt_events(sender_address,event_id desc)
 where status in ('sent','failed','unknown');

create or replace function mail_private.pause_until(p_sender text)
returns timestamptz language sql stable set search_path='' as $pause$
 with recent as (
  select status,recorded_at from mail_private.delivery_attempt_events
  where sender_address=p_sender and status in ('sent','failed','unknown')
  order by event_id desc limit 3
 )
 select case when count(*)=3 and bool_and(status in ('failed','unknown'))
  and max(recorded_at)-min(recorded_at)<=interval '15 minutes'
  and max(recorded_at)+interval '30 minutes'>now()
  then max(recorded_at)+interval '30 minutes' end from recent
$pause$;
revoke all on function mail_private.pause_until(text) from public,anon,authenticated;

create or replace function public.freight_mail_queue_health()
returns jsonb language plpgsql security definer set search_path='' as $health$
begin
 if not exists(select 1 from public.freight_mail_access where user_id=auth.uid()) then
  raise exception 'Mail access required';
 end if;
 return (select jsonb_build_object(
  'paused_until',mail_private.pause_until('benjamin@eurasiago.com'),
  'accepted',count(*) filter(where status='sent'),
  'failed',count(*) filter(where status='failed'),
  'unknown',count(*) filter(where status='unknown')
 ) from mail_private.delivery_attempt_events
 where sender_address='benjamin@eurasiago.com'
 and recorded_at>=now()-interval '24 hours' and status in ('sent','failed','unknown'));
end $health$;
revoke all on function public.freight_mail_queue_health() from public,anon;
grant execute on function public.freight_mail_queue_health() to authenticated;

create or replace function mail_private.worker(p_secret text,p_action text,p_id uuid,p_result jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path='' as $function$
declare m public.freight_mail_messages; cap integer; resume_at timestamptz; begin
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
 resume_at:=mail_private.pause_until('benjamin@eurasiago.com');
 if resume_at is not null then
  return jsonb_build_object('deferred_until',resume_at);
 end if;
 -- Bound simultaneous claims while earlier submissions have no terminal event.
 if (select count(*) from public.freight_mail_messages where status='sending'
     and sender_address='benjamin@eurasiago.com' and send_started_at>=now()-interval '10 minutes')>=3 then
  return jsonb_build_object('deferred_until',now()+interval '1 minute');
 end if;
 select daily_limit into cap from public.freight_mail_rules where id=1;
 if (select count(*) from public.freight_mail_messages where status in ('sending','sent','unknown') and send_started_at >= (date_trunc('day',now() at time zone 'Asia/Shanghai') at time zone 'Asia/Shanghai')) >= cap then
 return jsonb_build_object('deferred_until',((date_trunc('day',now() at time zone 'Asia/Shanghai')+interval '1 day 1 minute') at time zone 'Asia/Shanghai')); end if;
 update public.freight_mail_messages set status='sending',sender_address='benjamin@eurasiago.com',attempt_id=case when p_result->>'protocol'='2' then gen_random_uuid() end,send_stage=case when p_result->>'protocol'='2' then 'preparing' end,send_started_at=now() where id=p_id and status='scheduled' and scheduled_at<=now() returning * into m;
 if m.id is null then return '{}'::jsonb; end if;
 return jsonb_build_object('row',to_jsonb(m));
end $function$;
