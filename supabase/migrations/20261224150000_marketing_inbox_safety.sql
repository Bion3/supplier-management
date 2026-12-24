-- Do not automatically dispatch without checking bounces, replies and stop requests.
-- Ordinary mail, review-list import and enablement are not changed here.
create or replace function mail_private.inbox_marketing_ready() returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from freight_private.mail_connection c where c.id=1
  and c.error is null and c.last_sync>now()-interval '30 minutes'
  and c.backfill_target_cycle is not null and c.cycle>=c.backfill_target_cycle)
$$;
revoke all on function mail_private.inbox_marketing_ready() from public,anon,authenticated;
create or replace function public.freight_week_dispatch(p_secret text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 w date:=(now() at time zone 'Asia/Shanghai')::date;
 monday date:=date_trunc('week',now() at time zone 'Asia/Shanghai')::date;
 r jsonb;
 route text;
 msg uuid;
 actor_id uuid;
 items jsonb;
 n int:=0;
 cap int;
begin
 if not exists(select from mail_private.worker_credentials where id=1 and secret_hash=encode(sha256(convert_to(p_secret,'UTF8')),'hex'))
 then raise exception 'Unauthorized'; end if;
 perform pg_advisory_xact_lock(72744002);
 if not mail_private.inbox_marketing_ready() then return '[]'::jsonb; end if;
 update public.freight_mail_messages m set status='failed',error='营销计划已过期，取消发送'
  from mail_private.marketing_drafts d where m.id=d.message_id and d.run_day<w and m.status='scheduled';
 if not exists(select from mail_private.marketing_drafts where run_day=w) then
  select least(s.daily_limit,g.daily_limit) into cap from mail_private.marketing_settings s
   cross join public.freight_mail_rules g where g.id=1;
  if cap is null then raise exception '缺少全局发信配置'; end if;
  items:=mail_private.marketing_preview();
  for r in select value from jsonb_array_elements(items)
   where value->>'reason' is null and value->>'enabled'='true' limit cap loop
   select x.enabled_by into actor_id from mail_private.marketing_members x
    join public.freight_mail_access a on a.user_id=x.enabled_by where x.contact_id=r->>'id' and x.week_of=monday;
   if actor_id is null then continue; end if;
   route:=case r->>'lane' when '欧洲' then 'Europe' else 'Central Asia' end;
   insert into public.freight_mail_messages(company_id,contact_id,recipient,purpose,subject,body,status,owner_id,scheduled_at)
    values(r->>'company_id',r->>'id',r->>'recipient','开发客户','Rail freight from China to '||route,
     E'Hello,\n\nDo you have an upcoming shipment from China to '||route||
     E'? Please share the origin, destination, cargo volume and ready date so we can check rail options.\n\nBest regards,\nEurasiago Logistics\n\nTo stop receiving these updates, please reply "unsubscribe".',
     'scheduled',actor_id,now()+n*interval '30 seconds') returning id into msg;
   insert into mail_private.marketing_drafts values(msg,w,r->>'id',r->>'recipient',r->>'company_id',r->>'lane');
   n:=n+1;
  end loop;
  insert into mail_private.marketing_runs values(w,items,null)
   on conflict(run_day) do update set snapshot=excluded.snapshot;
 end if;
 -- Retry the same queue keys only. Never fill another batch on the same day.
 return (select coalesce(jsonb_agg(jsonb_build_object('id',m.id,'scheduled_at',m.scheduled_at)
  order by m.scheduled_at),'[]') from mail_private.marketing_drafts d
  join public.freight_mail_messages m on m.id=d.message_id
  join mail_private.marketing_members x on x.contact_id=d.contact_id
  where d.run_day=w and m.status='scheduled' and x.week_of=monday and x.enabled_by is not null);
end $$;
create or replace function mail_private.guard_marketing() returns trigger language plpgsql security definer set search_path='' as $$
declare d mail_private.marketing_drafts;
begin
 select * into d from mail_private.marketing_drafts where message_id=old.id;
 if not found then return new; end if;
 if new.subject is distinct from old.subject or new.body is distinct from old.body then
  raise exception '自动营销内容已锁定'; end if;
 if new.recipient is distinct from d.recipient or new.contact_id is distinct from d.contact_id
  or new.company_id is distinct from d.company_id or new.purpose is distinct from '开发客户'
 then raise exception '营销收件人已锁定'; end if;
 if new.status in ('scheduled','sending') and old.status is distinct from new.status then
  perform pg_advisory_xact_lock(72744002);
  if not mail_private.inbox_marketing_ready() then raise exception '收信授权异常或历史邮件尚未补同步，自动营销已阻止'; end if;
  if new.status='sending' and (select count(*) from mail_private.marketing_drafts md
    join public.freight_mail_messages m on m.id=md.message_id
    where m.status in ('sending','sent','unknown') and
     coalesce(m.send_started_at,m.sent_at,m.created_at)>=date_trunc('day',now() at time zone 'Asia/Shanghai') at time zone 'Asia/Shanghai')
    >=(select daily_limit from mail_private.marketing_settings)
  then raise exception '今日营销发送额度已用完'; end if;
  if not exists(select from mail_private.marketing_members x where x.contact_id=d.contact_id
   and x.company_id=d.company_id and x.lane=d.lane and x.recipient=d.recipient
   and d.run_day=(now() at time zone 'Asia/Shanghai')::date
   and x.week_of=date_trunc('week',now() at time zone 'Asia/Shanghai')::date
   and x.enabled_by=old.owner_id and x.recorded_at<=old.created_at
   and mail_private.marketing_check(x,old.id) is null)
  then raise exception '营销资格或联系状态变化，已阻止发送'; end if;
 end if;
 return new;
end $$;
