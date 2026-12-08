-- Recent browsing is explicit; existing unrestricted searches and permissions
-- are unchanged. Uses the existing (created_at desc, id desc) index.
begin;
create function public.freight_crm_recent_workspace(
 p_filters jsonb default '{}'::jsonb,
 p_offset integer default 0,
 p_limit integer default 30,
 p_mode text default 'page'
) returns jsonb
language plpgsql stable security invoker set search_path='' set jit=off set work_mem='16MB'
as $$
declare
 today date := (now() at time zone 'Asia/Shanghai')::date;
 lower_bound timestamptz := ((today-29)::timestamp at time zone 'Asia/Shanghai');
 upper_bound timestamptz := ((today+1)::timestamp at time zone 'Asia/Shanghai');
 ids text[];
 n bigint;
 result jsonb;
begin
 if p_mode is null or p_mode not in ('page','ids','stats') or jsonb_typeof(p_filters) is distinct from 'object' then
  raise exception 'invalid recent CRM query' using errcode='22023';
 end if;
 if p_mode='page' and p_filters='{}'::jsonb then
  select count(*) into n from public.freight_companies c where c.created_at>=lower_bound and c.created_at<upper_bound;
  select coalesce(array_agg(t.id order by t.created_at desc,t.id desc),'{}'::text[]) into ids from (
   select c.id,c.created_at from public.freight_companies c
   where c.created_at>=lower_bound and c.created_at<upper_bound
   order by c.created_at desc,c.id desc limit least(greatest(coalesce(p_limit,30),1),500) offset greatest(coalesce(p_offset,0),0)
  ) t;
  if cardinality(ids)=0 then
   return jsonb_build_object('total',n,'companies','[]'::jsonb,'contacts','[]'::jsonb,'followups','[]'::jsonb);
  end if;
  result:=public.freight_crm_page('{}'::jsonb,0,500,'page',ids);
  -- Hydrate only the page IDs. Keep the same order for stable date pagination.
  select jsonb_set(result,'{companies}',coalesce(jsonb_agg(c order by array_position(ids,c->>'id')),'[]'::jsonb))
   into result from jsonb_array_elements(coalesce(result->'companies','[]')) c;
  return jsonb_set(result,'{total}',to_jsonb(n));
 end if;

 select coalesce(array_agg(c.id order by c.created_at desc,c.id desc),'{}'::text[]) into ids
 from public.freight_companies c where c.created_at>=lower_bound and c.created_at<upper_bound;
 if p_mode='ids' and p_filters='{}'::jsonb then
  return jsonb_build_object('total',cardinality(ids),'ids',to_jsonb(ids));
 end if;
 return public.freight_crm_page(p_filters,p_offset,p_limit,p_mode,ids);
end;
$$;
revoke all on function public.freight_crm_recent_workspace(jsonb,integer,integer,text) from public,anon;
grant execute on function public.freight_crm_recent_workspace(jsonb,integer,integer,text) to authenticated;
commit;
