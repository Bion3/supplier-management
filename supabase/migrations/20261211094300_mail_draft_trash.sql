-- Keep deleted drafts out of all sending and history queries, but allow the owner to restore them.
create table if not exists mail_private.draft_trash (
 message_id uuid primary key, owner_id uuid not null, deleted_at timestamptz not null default now(),
 snapshot jsonb not null
);
alter table mail_private.draft_trash enable row level security;
revoke all on table mail_private.draft_trash from public, anon, authenticated;
create index if not exists draft_trash_owner_date_idx on mail_private.draft_trash(owner_id,deleted_at desc,message_id);

create or replace function public.freight_mail_draft_trash_move(p_ids uuid[], p_action text)
returns integer language plpgsql security definer set search_path='' as $function$
declare actor uuid:=auth.uid(); n int; changed int; selected uuid[];
begin
 if actor is null or not exists(select 1 from public.freight_mail_access where user_id=actor) then raise exception '未获邮件操作权限'; end if;
 n:=coalesce(cardinality(p_ids),0);
 if n not between 1 and 1000 or (select count(distinct id) from unnest(p_ids) x(id))<>n then raise exception '请选择 1–1000 封不同的草稿'; end if;
 if p_action='delete' then
  select array_agg(id) into selected from (
   select id from public.freight_mail_messages where owner_id=actor and id=any(p_ids) and status='draft'
    and scheduled_at is null and send_started_at is null and sent_at is null and attempt_id is null and message_id is null
   order by id for update
  ) locked;
  if cardinality(selected) is distinct from n then raise exception '草稿状态已变化；本次未删除，请刷新'; end if;
  if exists(select 1 from public.freight_mail_inbox where reply_message_id=any(selected))
     or exists(select 1 from mail_private.daily_outreach where message_id=any(selected)) then
   raise exception '所选草稿仍关联发送或收件记录；本次未删除';
  end if;
  with removed as (
   delete from public.freight_mail_messages m where m.owner_id=actor and m.status='draft' and m.id=any(selected) returning m.*
  ) insert into mail_private.draft_trash(message_id,owner_id,snapshot)
     select r.id,r.owner_id,to_jsonb(r) from removed r;
 elsif p_action='restore' then
  select array_agg(message_id) into selected from (
   select message_id from mail_private.draft_trash where owner_id=actor and message_id=any(p_ids)
   order by message_id for update
  ) locked;
  if cardinality(selected) is distinct from n then raise exception '已删除列表已变化；本次未恢复，请刷新'; end if;
  with restored as (
   delete from mail_private.draft_trash t where t.owner_id=actor and t.message_id=any(selected) returning t.snapshot
  ) insert into public.freight_mail_messages
    select m.* from restored r cross join lateral jsonb_populate_record(null::public.freight_mail_messages,r.snapshot) m
    where m.owner_id=actor and m.status='draft' and m.scheduled_at is null and m.send_started_at is null
      and m.sent_at is null and m.attempt_id is null and m.message_id is null;
 else raise exception '不支持的草稿操作';
 end if;
 get diagnostics changed=row_count;
 if changed<>n then raise exception '草稿数量已变化；本次未修改'; end if;
 return changed;
end;
$function$;

create or replace function public.freight_mail_draft_trash_list(p_offset int default 0)
returns table(id uuid,recipient text,subject text,created_at timestamptz,deleted_at timestamptz)
language plpgsql stable security definer set search_path='' as $function$
declare actor uuid:=auth.uid();
begin
 if actor is null or not exists(select 1 from public.freight_mail_access where user_id=actor) then raise exception '未获邮件操作权限'; end if;
 return query select t.message_id,t.snapshot->>'recipient',t.snapshot->>'subject',(t.snapshot->>'created_at')::timestamptz,t.deleted_at
 from mail_private.draft_trash t where t.owner_id=actor
 order by t.deleted_at desc,t.message_id offset greatest(coalesce(p_offset,0),0) limit 51;
end;
$function$;
revoke all on function public.freight_mail_draft_trash_move(uuid[],text) from public, anon, authenticated;
revoke all on function public.freight_mail_draft_trash_list(int) from public, anon, authenticated;
grant execute on function public.freight_mail_draft_trash_move(uuid[],text) to authenticated;
grant execute on function public.freight_mail_draft_trash_list(int) to authenticated;
