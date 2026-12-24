-- Forward-only copy refresh. No send state, recipient, or permission changes.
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
    values(r->>'company_id',r->>'id',r->>'recipient','开发客户','China to '||route||' rail freight',
     E'Hello,\n\nEurasiago arranges rail freight from China to '||route||
     E'. If you have a shipment to discuss, please reply with the origin, destination, cargo details and ready date so we can check options.\n\nBest regards,\nEurasiago Logistics\n\nIf you no longer wish to receive these business emails, reply "unsubscribe" and we will stop contacting you.',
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
