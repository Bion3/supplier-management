-- Existing registrations are never implicitly enrolled.
alter table mail_private.marketing_members add column week_of date, add column enabled_by uuid;
create or replace function mail_private.marketing_preview() returns jsonb language plpgsql set search_path='' as $$
declare items jsonb;
begin
 perform pg_advisory_xact_lock(72744002);
 with pool as materialized (
  select x.contact_id,x.company_id,c.company_name,x.recipient,x.lane,x.recorded_at,
   x.enabled_by,case when exists(select from mail_private.marketing_drafts d
     where d.contact_id=x.contact_id and d.run_day>=x.week_of) then '本周已处理，见发送任务'
    else mail_private.marketing_check(x) end reason
  from mail_private.marketing_members x left join public.freight_companies c on c.id=x.company_id
  where x.week_of=date_trunc('week',now() at time zone 'Asia/Shanghai')::date
 ), ranked as (
  select *,row_number() over(partition by company_id order by reason nulls first,recorded_at,contact_id) company_rank,
   row_number() over(partition by recipient order by reason nulls first,recorded_at,contact_id) address_rank from pool
 ), filtered as (
  select *,coalesce(reason,case when company_rank>1 or address_rank>1 then '企业或邮箱重复' end) exclusion from ranked
 ), numbered as (
  select *,row_number() over(order by exclusion nulls first,recorded_at,contact_id) pos from filtered
 )
 select coalesce(jsonb_agg(jsonb_build_object('id',contact_id,'company',company_name,'company_id',company_id,
  'recipient',recipient,'lane',lane,'reason',exclusion,'enabled',enabled_by is not null) order by pos),'[]')
 into items from numbered;
 return items;
end $$;

create or replace function public.freight_marketing(p_action text,p_ids text[] default '{}',p_lane text default null,
 p_evidence text default null,p_snapshot jsonb default null,p_limit integer default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 actor_id uuid:=auth.uid();
 w date:=(now() at time zone 'Asia/Shanghai')::date;
 items jsonb;
 monday date:=date_trunc('week',now() at time zone 'Asia/Shanghai')::date;
begin
 if not exists(select from public.freight_mail_access where user_id=actor_id) then raise exception '无邮件权限'; end if;
 perform pg_advisory_xact_lock(72744002);
 if p_action='candidates' then
  if p_lane is null or p_lane not in ('欧洲','中亚') then raise exception '请选择线路'; end if;
  -- Candidate data is read live. Reading it never grants sending permission.
  return (with shortlist as materialized (
    select distinct on (c.id) ct.id,c.id company_id,c.company_name,c.region,lower(trim(ct.value)) recipient,
      ct.mail_send_reviewed_at reviewed
    from public.freight_contacts ct join public.freight_companies c on c.id=ct.company_id
    where ct.channel='邮箱' and ct.status='有效' and ct.email_allowed
      and trim(ct.value) ~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$'
      and case p_lane when '欧洲' then c.region in ('德国','波兰','荷兰','法国','意大利','比利时','西班牙','英国','捷克','奥地利','瑞士','瑞典','丹麦')
  else c.region in ('哈萨克斯坦','乌兹别克斯坦','吉尔吉斯斯坦','塔吉克斯坦','土库曼斯坦') end
      and not exists(select from mail_private.marketing_members mm where mm.week_of=monday and mm.company_id=c.id)
    order by c.id,ct.mail_send_reviewed_at desc nulls last,ct.id
  ), sample as materialized (
    select * from shortlist order by reviewed desc nulls last,md5(company_id||monday::text) limit 100
  )
  select coalesce(jsonb_agg(to_jsonb(q)),'[]') from (
    select * from sample b where mail_private.marketing_check(
      row(b.id,b.company_id,b.recipient,p_lane,'',actor_id,now(),monday,null)::mail_private.marketing_members
    ) is null limit 70
  ) q);
 elsif p_action='settings' then
  return (select jsonb_build_object('limit',daily_limit) from mail_private.marketing_settings);
 elsif p_action='limit' then
  if p_limit is null or p_limit not between 1 and 1000 then raise exception '每日额度须为1至1000封'; end if;
  update mail_private.marketing_settings set daily_limit=p_limit;
 elsif p_action='history' then
  return (select coalesce(jsonb_agg(h),'[]') from (
   select d.run_day,d.lane,count(*) total,count(*) filter(where m.status='sent') sent,
    count(*) filter(where m.status in ('unknown','failed') or m.delivery_status like 'bounce%') errors,
    count(*) filter(where m.reply_status='已回复') replies
   from mail_private.marketing_drafts d left join public.freight_mail_messages m on m.id=d.message_id
   group by 1,2 order by 1 desc limit 52) h);
 elsif p_action='add' then
  if coalesce(length(trim(p_evidence)),0) not between 4 and 300 or cardinality(p_ids) not between 1 and 100
  then raise exception '请填写资格依据，每次登记1–100个邮箱'; end if;
  insert into mail_private.marketing_members
   select id,company_id,lower(trim(value)),p_lane,trim(p_evidence),actor_id,now(),monday,null
   from public.freight_contacts where channel='邮箱' and id=any(p_ids) and trim(value) ~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$'
   on conflict(contact_id) do update set recipient=excluded.recipient,company_id=excluded.company_id,lane=excluded.lane,
    evidence=excluded.evidence,recorded_by=actor_id,recorded_at=now(),week_of=monday,enabled_by=null;
 elsif p_action='remove' then
  delete from mail_private.marketing_members where contact_id=any(p_ids) and week_of=monday;
 elsif p_action='enable_week' then
  items:=mail_private.marketing_preview();
  if items is distinct from p_snapshot then raise exception '清单已变化，请重新核对'; end if;
  update mail_private.marketing_members set enabled_by=actor_id
   where week_of=monday and enabled_by is null and contact_id in
    (select j->>'id' from jsonb_array_elements(items) j where j->>'reason' is null);
  if not found then raise exception '没有可开启的邮箱'; end if;
 elsif p_action='pause' then
  update mail_private.marketing_members set enabled_by=null where week_of=monday;
 elsif p_action is distinct from 'preview' then raise exception '请刷新营销计划页面'; end if;
 if p_action in ('pause','remove','add') then
  update public.freight_mail_messages m set status='failed',error='本周计划暂停或收件人变更，取消发送'
   from mail_private.marketing_drafts d where m.id=d.message_id and m.status='scheduled'
    and d.run_day>=monday and (p_action='pause' or d.contact_id=any(p_ids));
 end if;
 insert into mail_private.marketing_log values(now(),actor_id,p_action,jsonb_build_object('ids',p_ids,'lane',p_lane,'evidence',p_evidence));
 return jsonb_build_object('week',monday,'limit',(select daily_limit from mail_private.marketing_settings),
  'items',mail_private.marketing_preview());
end $$;

create function public.freight_week_dispatch(p_secret text) returns jsonb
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
revoke execute on function public.freight_week_dispatch(text) from public,authenticated;
grant execute on function public.freight_week_dispatch(text) to anon;
revoke execute on function public.freight_marketing_daily(text) from anon,public,authenticated;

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
