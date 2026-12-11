-- Reconcile, never enqueue. Keep the existing one-message audit and locking checks.
create or replace function public.freight_mail_bulk_review(p_rows jsonb, p_decision text, p_reason text)
returns integer
language plpgsql
security definer
set search_path = ''
as $function$
declare actor uuid := auth.uid(); n integer; row_request record; m public.freight_mail_messages;
begin
 if actor is null or not exists(select 1 from public.freight_mail_access a where a.user_id=actor) then
  raise exception '未获邮件核对权限';
 end if;
 if p_decision is null or p_decision not in ('confirmed_unsent','prepare_failed')
    or p_reason is null or length(trim(p_reason)) not between 2 and 500 then
  raise exception '只可退回草稿，且须填写核对依据';
 end if;
 if jsonb_typeof(p_rows) is distinct from 'array' then raise exception '请选择邮件'; end if;
 n := jsonb_array_length(p_rows);
 if n not between 1 and 200 then raise exception '每次请选择 1–200 封邮件'; end if;
 if (select count(distinct r.id) from jsonb_to_recordset(p_rows) as r(id uuid)) <> n then
  raise exception '邮件选择重复或无效';
 end if;
 for row_request in
  select * from jsonb_to_recordset(p_rows) as r(id uuid, attempt uuid, started timestamptz) order by id
 loop
  select * into m from public.freight_mail_messages where id=row_request.id and owner_id=actor for update;
  if not found or m.sent_at is not null or m.message_id is not null
     or coalesce(left(m.delivery_status,7) = 'bounce_',false)
     or coalesce(m.send_stage in ('accepted','reviewed_sent'),false) then
   raise exception '所选邮件已变化或无法退回，请刷新';
  end if;
  perform public.freight_mail_review(row_request.id,row_request.attempt,row_request.started,p_decision,p_reason);
 end loop;
 return n;
end;
$function$;
revoke all on function public.freight_mail_bulk_review(jsonb,text,text) from public, anon, authenticated;
grant execute on function public.freight_mail_bulk_review(jsonb,text,text) to authenticated;
