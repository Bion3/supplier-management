-- Supplier mail stays distinct from customer contacts and uses the existing queue.
-- Fail closed if a newer production queue guard would otherwise be replaced.
do $$
begin
 if not exists (
  select 1 from pg_catalog.pg_proc
  where oid=to_regprocedure('public.freight_mail_prepare_batch(uuid[],timestamptz)')
    and md5(trim(both E'\n' from prosrc))='ebd9339444f6a7f3ecce278626b53659'
 ) or not exists (
  select 1 from pg_catalog.pg_proc
  where oid=to_regprocedure('mail_private.worker(text,text,uuid,jsonb)')
    and md5(trim(both E'\n' from prosrc))='1972feb6fb376e5069dd06e8b8316935'
 ) then raise exception 'Mail queue definitions have changed; reconcile the supplier migration before applying.';
 end if;
end $$;
alter table public.freight_mail_messages add column supplier_id uuid;
alter table public.freight_mail_messages drop constraint freight_mail_messages_purpose_check;
alter table public.freight_mail_messages add constraint freight_mail_messages_purpose_check
 check ((supplier_id is null and purpose in ('开发客户','维护客户','测试'))
     or (supplier_id is not null and company_id is null and contact_id is null and purpose in ('供应商询价','供应商订舱与操作','供应商对账','供应商合作')));
alter table public.freight_mail_templates drop constraint freight_mail_templates_purpose_check;
alter table public.freight_mail_templates add constraint freight_mail_templates_purpose_check
 check (purpose in ('开发客户','维护客户','供应商询价','供应商订舱与操作','供应商对账','供应商合作'));
-- Keep the original supplier ID on historical mail even if the company is
-- later removed. Every new send resolves the ID and checks the live address.
create index if not exists freight_mail_supplier_safety_email on public.freight_mail_messages(lower(btrim(recipient)))
 where reply_status='拒绝联系' or delivery_status in ('bounce_invalid','bounce_dns') or status in ('scheduled','sending','unknown');
create index if not exists freight_mail_inbox_permanent_bounce_address on public.freight_mail_inbox(bounce_recipient)
 where mail_kind in ('bounce_invalid','bounce_dns');

create function public.freight_supplier_mail_reason(p_supplier uuid,p_email text)
returns text language plpgsql stable security invoker set search_path='' as $$
begin
 if auth.uid() is null or not exists(select 1 from public.freight_mail_access a where a.user_id=auth.uid()) then
  raise exception '账号未获邮件系统权限。';
 end if;
 if coalesce(length(p_email),0) not between 3 and 254 or p_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then
  return '邮箱格式无效。';
 end if;
 if not (exists(select 1 from public.suppliers s where s.id=p_supplier and s.status in ('active','pending') and lower(btrim(s.email))=lower(btrim(p_email)))
 and not exists(select 1 from public.freight_contacts x where x.channel='邮箱' and (not x.email_allowed or x.status='失效') and lower(btrim(x.value))=lower(btrim(p_email)))
 and not exists(select 1 from public.freight_mail_inbox x where x.bounce_recipient=lower(btrim(p_email)) and x.mail_kind in ('bounce_invalid','bounce_dns'))
 and not exists(select 1 from public.freight_mail_messages x where lower(btrim(x.recipient))=lower(btrim(p_email))
   and (x.reply_status='拒绝联系' or x.delivery_status in ('bounce_invalid','bounce_dns')
       or (true and x.status in ('scheduled','sending','unknown'))))) then
  return '邮箱已变更、被停发、收到永久退信，或有排队中／待核实的记录。请核对供应商和发送任务。';
 end if;
 return '';
end;$$;
revoke all on function public.freight_supplier_mail_reason(uuid,text) from public,anon;
grant execute on function public.freight_supplier_mail_reason(uuid,text) to authenticated;

CREATE OR REPLACE FUNCTION public.freight_mail_prepare_batch(p_ids uuid[], p_scheduled_at timestamp with time zone)
 RETURNS TABLE(id uuid, status text, scheduled_at timestamp with time zone, error text)
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
 if auth.uid() is null or not exists(select 1 from public.freight_mail_access a where a.user_id=auth.uid()) then raise exception '账号未获邮件系统权限。'; end if;
 if coalesce(array_length(p_ids,1),0) not between 1 and 1000 or array_position(p_ids,null) is not null then raise exception '批次需包含1至1000个草稿编号。'; end if;
 if p_scheduled_at is null or p_scheduled_at<=clock_timestamp()+interval '30 seconds' then raise exception '请选择未来的发送时间。'; end if;
 -- Serialize supplier submissions so a second click or tab sees the first queued row.
 if array_length(p_ids,1)=1 and exists(select 1 from public.freight_mail_messages m where m.id=p_ids[1] and m.supplier_id is not null) then
  perform pg_advisory_xact_lock(72744001);
 end if;
 return query
 with inputs as(select x.value as mail_id,min(x.ordinality) as position from unnest(p_ids) with ordinality x(value,ordinality) group by x.value),
 updated as(
  update public.freight_mail_messages m set status='scheduled',scheduled_at=p_scheduled_at,owner_id=auth.uid(),error=null
  from inputs i
  where m.id=i.mail_id and m.status='draft'
  and (
    (m.supplier_id is null and m.purpose in ('维护客户','开发客户') and exists(
       select 1 from public.freight_contacts c where c.id=m.contact_id and c.company_id=m.company_id
        and c.channel='邮箱' and public.freight_mail_contact_ready(c.status,c.email_allowed,c.mail_send_reviewed_at)
        and lower(btrim(c.value))=lower(btrim(m.recipient))))
    or (m.supplier_id is not null and m.owner_id=auth.uid() and array_length(p_ids,1)=1 and exists(select 1 from public.suppliers s where s.id=m.supplier_id and s.status in ('active','pending') and lower(btrim(s.email))=lower(btrim(m.recipient)))
 and not exists(select 1 from public.freight_contacts x where x.channel='邮箱' and (not x.email_allowed or x.status='失效') and lower(btrim(x.value))=lower(btrim(m.recipient)))
 and not exists(select 1 from public.freight_mail_inbox x where x.bounce_recipient=lower(btrim(m.recipient)) and x.mail_kind in ('bounce_invalid','bounce_dns'))
 and not exists(select 1 from public.freight_mail_messages x where lower(btrim(x.recipient))=lower(btrim(m.recipient))
   and (x.reply_status='拒绝联系' or x.delivery_status in ('bounce_invalid','bounce_dns')
       or (x.id<>m.id and x.status in ('scheduled','sending','unknown')))))
  )
  and m.recipient ~ '^[A-Za-z0-9.!#$%&''*+/=?^_`{|}~-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$'
  and length(m.recipient)<=254
  and m.subject !~ E'[\r\n]' and m.subject !~ '\{\{[^}]+\}\}' and m.body !~ '\{\{[^}]+\}\}'
  and not exists(select 1 from public.freight_contacts b where b.channel='邮箱' and b.email_allowed=false and lower(btrim(b.value))=lower(btrim(m.recipient)))
  returning m.id as mail_id
 )
 select i.mail_id,case when u.mail_id is not null then 'scheduled' else 'draft' end,
 case when u.mail_id is not null then p_scheduled_at else null::timestamptz end,
 case when u.mail_id is null then '草稿不可发送：请核对草稿状态、邮箱地址和发送许可。' else null::text end
 from inputs i left join updated u on u.mail_id=i.mail_id order by i.position;
end;$function$;

CREATE OR REPLACE FUNCTION mail_private.worker(p_secret text, p_action text, p_id uuid, p_result jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare m public.freight_mail_messages; cap integer; resume_at timestamptz; begin
 if not exists(select 1 from mail_private.worker_credentials where id=1 and secret_hash=pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(p_secret,'UTF8')),'hex')) then raise exception 'Invalid worker credential'; end if;
 if auth.uid() is not null and not exists(select 1 from public.freight_mail_access where user_id=auth.uid()) then raise exception 'Invalid caller'; end if;
 select * into m from public.freight_mail_messages where id=p_id for update;
 if m.id is null then return '{}'::jsonb; end if;
 if p_action='begin_smtp' then
  if m.status='sending' and m.send_stage='preparing' and m.attempt_id::text=p_result->>'attempt_id' then
   if m.supplier_id is not null and not (exists(select 1 from public.suppliers s where s.id=m.supplier_id and s.status in ('active','pending') and lower(btrim(s.email))=lower(btrim(m.recipient)))
 and not exists(select 1 from public.freight_contacts x where x.channel='邮箱' and (not x.email_allowed or x.status='失效') and lower(btrim(x.value))=lower(btrim(m.recipient)))
 and not exists(select 1 from public.freight_mail_inbox x where x.bounce_recipient=lower(btrim(m.recipient)) and x.mail_kind in ('bounce_invalid','bounce_dns'))
 and not exists(select 1 from public.freight_mail_messages x where lower(btrim(x.recipient))=lower(btrim(m.recipient))
   and (x.reply_status='拒绝联系' or x.delivery_status in ('bounce_invalid','bounce_dns')
       or (x.id<>m.id and x.status in ('sending','unknown'))))) then
    update public.freight_mail_messages set status='failed',error='供应商邮箱或发送状态已变化，未提交 SMTP。' where id=p_id;
    return '{}'::jsonb;
   end if;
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
 elsif m.supplier_id is not null then
  if not (exists(select 1 from public.suppliers s where s.id=m.supplier_id and s.status in ('active','pending') and lower(btrim(s.email))=lower(btrim(m.recipient)))
 and not exists(select 1 from public.freight_contacts x where x.channel='邮箱' and (not x.email_allowed or x.status='失效') and lower(btrim(x.value))=lower(btrim(m.recipient)))
 and not exists(select 1 from public.freight_mail_inbox x where x.bounce_recipient=lower(btrim(m.recipient)) and x.mail_kind in ('bounce_invalid','bounce_dns'))
 and not exists(select 1 from public.freight_mail_messages x where lower(btrim(x.recipient))=lower(btrim(m.recipient))
   and (x.reply_status='拒绝联系' or x.delivery_status in ('bounce_invalid','bounce_dns')
       or (x.id<>m.id and x.status in ('sending','unknown'))))) then
   update public.freight_mail_messages set status='failed',error='供应商邮箱无效、已停发或有未确认的发送任务。' where id=p_id;
   return '{}'::jsonb;
  end if;
 elsif not exists(select 1 from public.freight_contacts c where c.id=m.contact_id and c.company_id=m.company_id and c.channel='邮箱' and public.freight_mail_contact_ready(c.status,c.email_allowed,c.mail_send_reviewed_at) and lower(trim(c.value))=lower(m.recipient))
 or exists(select 1 from public.freight_contacts c where c.channel='邮箱' and not c.email_allowed and lower(trim(c.value))=lower(m.recipient)) then
  update public.freight_mail_messages set status='failed',error='收件邮箱无效或不允许发送' where id=p_id and status='scheduled';return '{}'::jsonb;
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
