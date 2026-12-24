-- Keep the existing worker compatible; atomically install a verified replacement
-- under the same lease, reset pagination and expose full-traversal progress.
alter table freight_private.mail_connection
 add column if not exists reauthorized_at timestamptz,
 add column if not exists backfill_target_cycle integer;

create or replace function public.freight_inbox_reauth(p_secret text,p_action text,p_lease uuid default null,p_data jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
declare c freight_private.mail_connection;
begin
 select * into c from freight_private.mail_connection where id=1 for update;
 if c.id is null or p_secret is null or p_secret='' or c.secret_hash is distinct from encode(extensions.digest(p_secret,'sha256'),'hex') then raise exception 'Forbidden';end if;
 if p_action='status' then
  return jsonb_build_object('reauthorized_at',c.reauthorized_at,'backfill_pending',c.backfill_target_cycle is not null and (c.cycle<c.backfill_target_cycle or c.error is not null),'backfill_complete',c.backfill_target_cycle is not null and c.cycle>=c.backfill_target_cycle and c.error is null,'last_sync',c.last_sync,'error',c.error);
 end if;
 if p_action='claim' then
  if p_lease is null then raise exception 'Missing lease';end if;
  if c.lease_until>now() then return jsonb_build_object('busy',true);end if;
  update freight_private.mail_connection set lease=p_lease,lease_until=now()+interval '150 seconds' where id=1;
  return jsonb_build_object('busy',false);
 end if;
 if p_lease is null or c.lease is distinct from p_lease or c.lease_until is null or c.lease_until<=now() then raise exception 'Lease lost';end if;
 if p_action='release' then
  update freight_private.mail_connection set lease=null,lease_until=null where id=1;
  return jsonb_build_object('released',true);
 end if;
 if p_action='replace' then
  if coalesce(length(p_data->>'cipher'),0)<50 or length(p_data->>'cipher')>30000 then raise exception 'Invalid ciphertext';end if;
  update freight_private.mail_connection set cipher=p_data->>'cipher',lease=null,lease_until=null,page_token=null,reauthorized_at=now(),backfill_target_cycle=cycle+1,error='授权已恢复，等待补同步' where id=1;
  return jsonb_build_object('saved',true);
 end if;
 raise exception 'Invalid action';
end $$;
revoke all on function public.freight_inbox_reauth(text,text,uuid,jsonb) from public,authenticated;
grant execute on function public.freight_inbox_reauth(text,text,uuid,jsonb) to anon;
