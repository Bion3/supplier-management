-- One deduplicated private copy, shared only by authorized mail staff.
create table public.freight_mail_inline_assets (
 id text primary key check (id ~ '^[0-9a-f]{64}$'),
 mime text not null check (mime in ('image/jpeg','image/png')),
 data text not null check (char_length(data) between 16 and 382296 and data ~ '^[A-Za-z0-9+/]+={0,2}$'),
 created_at timestamptz not null default now(),
 constraint freight_mail_inline_asset_bytes check (
   octet_length(decode(data,'base64')) between 12 and 286720
   and id=encode(sha256(decode(data,'base64')),'hex')
   and case mime
     when 'image/jpeg' then substring(decode(data,'base64') from 1 for 3)=decode('ffd8ff','hex')
     when 'image/png' then substring(decode(data,'base64') from 1 for 8)=decode('89504e470d0a1a0a','hex')
     else false end
 )
);
alter table public.freight_mail_inline_assets enable row level security;
revoke all on public.freight_mail_inline_assets from public,anon,authenticated;
grant select,insert on public.freight_mail_inline_assets to authenticated;
create policy mail_inline_read on public.freight_mail_inline_assets for select to authenticated
 using (exists(select 1 from public.freight_mail_access a where a.user_id=(select auth.uid())));
create policy mail_inline_insert on public.freight_mail_inline_assets for insert to authenticated
 with check (exists(select 1 from public.freight_mail_access a where a.user_id=(select auth.uid())));

-- Same worker credential as scheduled mail; no arbitrary asset-download capability.
create function mail_private.inline_assets(p_secret text,p_id uuid)
returns table(id text,mime text,data text)
language plpgsql stable security definer set search_path='' as $$
declare message_body text; prefix constant text:='EURASIAGO_RICH_V1:';
begin
 if (select auth.uid()) is not null or not exists (
  select 1 from mail_private.worker_credentials w where w.id=1 and
   w.secret_hash=pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(p_secret,'UTF8')),'hex')
 ) then raise exception 'Invalid worker credential' using errcode='42501'; end if;
 select m.body into message_body from public.freight_mail_messages m
 where m.id=p_id and m.status='sending' and m.scheduled_at is not null
   and m.send_started_at>=now()-interval '10 minutes'
   and exists(select 1 from public.freight_mail_access a where a.user_id=m.owner_id);
 if message_body is null or not pg_catalog.starts_with(message_body,prefix) then return; end if;
 return query
 with recursive nodes(n) as (
  select jsonb_array_elements(substring(message_body,length(prefix)+1)::jsonb)
  union all
  select child.n from nodes p cross join lateral jsonb_array_elements(
   case when jsonb_typeof(p.n->'children')='array' then p.n->'children' else '[]'::jsonb end
  ) child(n)
 ), refs as (
  select distinct n->>'asset' as asset from nodes
  where n->>'tag'='img' and (n->>'asset') ~ '^[0-9a-f]{64}$' limit 5
 )
 select a.id,a.mime,a.data from public.freight_mail_inline_assets a join refs r on r.asset=a.id
 where (select count(*) from refs)<=4;
end $$;
revoke all on function mail_private.inline_assets(text,uuid) from public,anon,authenticated;
grant execute on function mail_private.inline_assets(text,uuid) to anon;
create function public.freight_mail_worker_inline_assets(p_secret text,p_id uuid)
returns table(id text,mime text,data text)
language sql stable security invoker set search_path='' as $$
 select * from mail_private.inline_assets(p_secret,p_id)
$$;
revoke all on function public.freight_mail_worker_inline_assets(text,uuid) from public,anon,authenticated;
grant execute on function public.freight_mail_worker_inline_assets(text,uuid) to anon;
