create table mail_private.marketing_settings (
 id boolean primary key default true check(id),
 daily_limit integer not null default 10 check(daily_limit between 1 and 1000)
);
insert into mail_private.marketing_settings default values;
revoke all on mail_private.marketing_settings from public,anon,authenticated;
create trigger crm_business_audit after update on mail_private.marketing_settings
 for each row execute function audit_private.capture_business_change('邮件','id','','','daily_limit');

-- No permissions are inferred from import defaults. Consent follows the exact address.
create table mail_private.marketing_members (
 contact_id text primary key, company_id text not null, recipient text not null,
 lane text not null check(lane in ('欧洲','中亚')), evidence text not null,
 recorded_by uuid not null, recorded_at timestamptz default now()
);
create table mail_private.marketing_runs (
 run_day date primary key, snapshot jsonb not null, approved_by uuid
);
create table mail_private.marketing_drafts (
 message_id uuid primary key, run_day date not null, contact_id text not null,
 recipient text not null, company_id text not null, lane text not null,
 unique(run_day,contact_id)
);
create table mail_private.marketing_log (
 happened_at timestamptz default now(), actor uuid, action text, details jsonb
);
revoke all on mail_private.marketing_members,mail_private.marketing_runs,
 mail_private.marketing_drafts,mail_private.marketing_log from public,anon,authenticated;

create function mail_private.marketing_check(x mail_private.marketing_members, skip_id uuid default null)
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
  and (m.company_id=x.company_id or lower(trim(m.recipient))=x.recipient)
  and (m.status in ('scheduled','sending','unknown') or m.delivery_status like 'bounce%' or m.reply_status<>'待回复'
   or (m.purpose<>'测试' and (m.status in ('draft','failed') or coalesce(m.sent_at,m.created_at)>now()-interval '30 days'))))
 then '已有任务、回复、异常或30天内联系过'
 end
$$;

create function mail_private.marketing_preview() returns jsonb language plpgsql set search_path='' as $$
declare
 w date:=(now() at time zone 'Asia/Shanghai')::date;
 items jsonb;
begin
 perform pg_advisory_xact_lock(72744002);
 select snapshot into items from mail_private.marketing_runs where run_day=w and approved_by is not null;
 if found then return items; end if;
 with pool as materialized (
  select x.contact_id,x.company_id,c.company_name,x.recipient,x.lane,x.recorded_at,
   mail_private.marketing_check(x) reason
  from mail_private.marketing_members x left join public.freight_companies c on c.id=x.company_id
 ), ranked as (
  select *,row_number() over(partition by company_id order by reason nulls first,recorded_at,contact_id) company_rank,
   row_number() over(partition by recipient order by reason nulls first,recorded_at,contact_id) address_rank from pool
 ), filtered as (
  select *,coalesce(reason,case when company_rank>1 or address_rank>1 then '企业或邮箱重复' end) exclusion from ranked
 ), numbered as (
  select *,row_number() over(order by exclusion nulls first,recorded_at,contact_id) pos from filtered
 )
 select coalesce(jsonb_agg(jsonb_build_object('id',contact_id,'company',company_name,'company_id',company_id,
  'recipient',recipient,'lane',lane,'reason',coalesce(exclusion,case when pos>(select daily_limit from mail_private.marketing_settings) then '超过今日额度' end)) order by pos),'[]')
 into items from numbered;
 insert into mail_private.marketing_runs values(w,items,null)
 on conflict(run_day) do update set snapshot=excluded.snapshot where marketing_runs.snapshot is distinct from excluded.snapshot;
 return items;
end $$;

create function public.freight_marketing_daily(p_secret text) returns integer
language plpgsql security definer set search_path='' as $$
begin
 if not exists(select from mail_private.worker_credentials where id=1 and secret_hash=encode(sha256(convert_to(p_secret,'UTF8')),'hex'))
 then raise exception 'Unauthorized'; end if;
 return jsonb_array_length(jsonb_path_query_array(mail_private.marketing_preview(),'$[*] ? (@.reason == null)'));
end $$;

create function public.freight_marketing(p_action text,p_ids text[] default '{}',p_lane text default null,
 p_evidence text default null,p_snapshot jsonb default null,p_limit integer default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 actor_id uuid:=auth.uid();
 w date:=(now() at time zone 'Asia/Shanghai')::date;
 items jsonb;
 r jsonb;
 msg uuid;
 route text;
begin
 if not exists(select from public.freight_mail_access where user_id=actor_id) then raise exception '无邮件权限'; end if;
 perform pg_advisory_xact_lock(72744002);
 if p_action='settings' then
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
   select id,company_id,lower(trim(value)),p_lane,trim(p_evidence),actor_id,now()
   from public.freight_contacts where channel='邮箱' and id=any(p_ids) and trim(value) ~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$'
   on conflict(contact_id) do update set recipient=excluded.recipient,company_id=excluded.company_id,lane=excluded.lane,
    evidence=excluded.evidence,recorded_by=actor_id,recorded_at=now();
 elsif p_action='remove' then
  delete from mail_private.marketing_members where contact_id=any(p_ids);
 elsif p_action='approve' then
  if exists(select from mail_private.marketing_runs where run_day=w and approved_by is not null)
  then raise exception '今日已生成草稿'; end if;
  items:=mail_private.marketing_preview();
  if items is distinct from p_snapshot then raise exception '名单已变更，请重新预览'; end if;
  for r in select value from jsonb_array_elements(items) where value->>'reason' is null loop
   route:=case r->>'lane' when '欧洲' then 'Europe' else 'Central Asia' end;
   insert into public.freight_mail_messages(company_id,contact_id,recipient,purpose,subject,body,status,owner_id)
    values(r->>'company_id',r->>'id',r->>'recipient','开发客户','Rail freight from China to '||route,
     E'Hello,\n\nDo you have an upcoming shipment from China to '||route||
     E'? Please share the origin, destination, cargo volume and ready date so we can check rail options.\n\nBest regards,\nEurasiago Logistics\n\nTo stop receiving these updates, please reply "unsubscribe".',
     'draft',actor_id) returning id into msg;
   insert into mail_private.marketing_drafts values(msg,w,r->>'id',r->>'recipient',r->>'company_id',r->>'lane');
  end loop;
  if msg is null then raise exception '今日无符合条件的客户'; end if;
  update mail_private.marketing_runs set approved_by=actor_id where run_day=w;
 elsif p_action is distinct from 'preview' then raise exception '未知操作';
 end if;
 insert into mail_private.marketing_log values(now(),actor_id,p_action,jsonb_build_object('ids',p_ids,'lane',p_lane,'evidence',p_evidence));
 items:=mail_private.marketing_preview();
 return jsonb_build_object('day',w,'limit',(select daily_limit from mail_private.marketing_settings),'items',items,'approved',
  exists(select from mail_private.marketing_runs where run_day=w and approved_by is not null));
end $$;

create function mail_private.guard_marketing() returns trigger language plpgsql security definer set search_path='' as $$
declare d mail_private.marketing_drafts;
begin
 select * into d from mail_private.marketing_drafts where message_id=old.id;
 if not found then return new; end if;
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
   and mail_private.marketing_check(x,old.id) is null)
  then raise exception '营销资格或联系状态变化，已阻止发送'; end if;
 end if;
 return new;
end $$;
create trigger guard_marketing before update on public.freight_mail_messages
 for each row execute function mail_private.guard_marketing();
revoke execute on function public.freight_marketing(text,text[],text,text,jsonb,integer) from public,anon;
grant execute on function public.freight_marketing(text,text[],text,text,jsonb,integer) to authenticated;
revoke execute on function public.freight_marketing_daily(text) from public,authenticated;
grant execute on function public.freight_marketing_daily(text) to anon;
revoke execute on function mail_private.marketing_preview(),mail_private.marketing_check(mail_private.marketing_members,uuid)
 from public,anon,authenticated;
-- Retire the previous cron entry point even during a rolling deployment.
do $$
begin
 if to_regprocedure('public.freight_mail_daily_prepare(text,boolean)') is not null then
  revoke execute on function public.freight_mail_daily_prepare(text,boolean) from public,anon,authenticated;
 end if;
 if to_regprocedure('mail_private.daily_prepare(text,boolean)') is not null then
  revoke execute on function mail_private.daily_prepare(text,boolean) from public,anon,authenticated;
 end if;
end $$;
create trigger crm_business_audit after insert or update or delete on mail_private.marketing_members
 for each row execute function audit_private.capture_business_change('邮件','contact_id','','company_id','contact_id,company_id,lane,recorded_at');
create trigger crm_business_audit after insert or update on mail_private.marketing_runs
 for each row execute function audit_private.capture_business_change('邮件','run_day','','','run_day,approved_by');
