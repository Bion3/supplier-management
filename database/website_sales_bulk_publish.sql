-- Deploy after unified_approved_sales_quotes. Does not publish or change existing data.
create or replace function public.freight_publish_approved_quotes(p_quotes jsonb)
returns table(published_count integer, scheduled_count integer)
language plpgsql security invoker set search_path='' as $$
declare
  requested integer;
  done integer;
  future integer;
begin
  if auth.uid() is null then raise exception '请先登录'; end if;
  if p_quotes is null or jsonb_typeof(p_quotes) <> 'array' then
    raise exception '报价清单格式不正确';
  end if;
  requested := jsonb_array_length(p_quotes);
  if requested not between 1 and 1000 then
    raise exception '每次最多发布 1000 条，请缩小筛选范围';
  end if;
  -- Existing staff RLS and publication trigger remain authoritative for every row.
  -- Any failure raises within the transaction: no subset can be published.
  with requested_quotes as (
    select v.id,v.updated_at
    from jsonb_to_recordset(p_quotes) as v(id uuid, updated_at timestamptz)
  ), changed as (
    update public.freight_public_quotes q set status='active'
    from requested_quotes v
    where q.id=v.id and q.status='draft' and q.updated_at=v.updated_at
    returning q.valid_from
  )
  select count(*)::integer, count(*) filter(where valid_from>(now() at time zone 'Asia/Shanghai')::date)::integer
    into done,future from changed;
  if done<>requested then
    raise exception '草稿、权限或报价版本已变化；本批没有发布，请刷新后重试';
  end if;
  return query select done,future;
end;
$$;
revoke all on function public.freight_publish_approved_quotes(jsonb) from public, anon, authenticated;
grant execute on function public.freight_publish_approved_quotes(jsonb) to authenticated;

-- Protect the previewed version if a draft is edited by another staff member.
create or replace function public.freight_stamp_edited_sale_draft()
returns trigger language plpgsql set search_path='' as $$
begin
 if old.status='draft' and new.status='draft'
    and (to_jsonb(old)-'updated_at') is distinct from (to_jsonb(new)-'updated_at') then
  new.updated_at=clock_timestamp();
 end if;
 return new;
end;
$$;
revoke all on function public.freight_stamp_edited_sale_draft() from public, anon, authenticated;
drop trigger if exists freight_stamp_edited_sale_draft on public.freight_public_quotes;
create trigger freight_stamp_edited_sale_draft before update on public.freight_public_quotes
 for each row execute function public.freight_stamp_edited_sale_draft();
