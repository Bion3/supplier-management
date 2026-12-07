-- Additive CRM facet optimization. No data changes and no new grants on underlying tables.
-- Common global/role-only selectors produce the same owners, import groups and mail groups.
-- Unsupported filter combinations retain the existing SQL and its semantics.
begin;

create function public.freight_crm_facets_v2(p_filters jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
stable
security invoker
set search_path to ''
set jit to 'off'
set work_mem to '16MB'
as $function$
declare v_result jsonb;
begin
 if jsonb_typeof(p_filters) is distinct from 'object' then
  return public.freight_crm_page(p_filters,0,30,'facets',null);
 end if;
 if exists (select 1 from jsonb_each_text(p_filters) f(key,value)
            where f.key<>'role' and coalesce(f.value,'')<>'') then
  return public.freight_crm_page(p_filters,0,30,'facets',null);
 end if;

 with companies as materialized (
  select c.id,c.owner from public.freight_companies c
  where (coalesce(p_filters->>'role','')='' or c.role=p_filters->>'role')
 ), contact_groups as materialized (
  select x.company_id,g.name,(x.channel='邮箱' and btrim(x.value)<>'') as mail
  from public.freight_contacts x
  join companies c on c.id=x.company_id
  cross join lateral unnest(x.mail_groups) g(name)
  where cardinality(x.mail_groups)>0 and g.name is not null and g.name<>''
 ), source_groups as (
  select c.id, case when ref.value ? 'batch' then ref.value->>'batch'
    when jsonb_typeof(ref.value)='string' and (ref.value #>> '{}')~'^[A-Z][A-Z0-9-]*-[0-9]{8}$' then ref.value #>> '{}' end as name
  from public.freight_companies c
  cross join lateral jsonb_array_elements(c.source_refs) ref(value)
  where (coalesce(p_filters->>'role','')='' or c.role=p_filters->>'role')
 ), all_groups as (
  select id,name from source_groups where name<>''
  union
  select company_id,name from contact_groups
  union
  select c.id, m[1] from public.freight_companies c
    cross join lateral regexp_matches(c.notes,'(?:^|\n)采集批次[：:]\s*([^\r\n]+)','g') m
    where (coalesce(p_filters->>'role','')='' or c.role=p_filters->>'role') and c.notes like '%采集批次%' and m[1]<>''
 ), groups as (
  select name,count(*) n from all_groups group by name
 ), mail_groups as (
  select name,count(distinct company_id) n from contact_groups
  where mail and btrim(name)<>''
  group by name
 ), owners as (
  select distinct owner from companies where owner<>''
 )
 select jsonb_build_object(
  'owners',coalesce((select jsonb_agg(owner order by owner) from owners),'[]'::jsonb),
  'groups',coalesce((select jsonb_agg(jsonb_build_object('name',name,'count',n) order by name) from groups),'[]'::jsonb),
  'mail_groups',coalesce((select jsonb_agg(jsonb_build_object('name',name,'count',n) order by name) from mail_groups),'[]'::jsonb)
 )
 into v_result;
 return v_result;
end
$function$;

revoke all on function public.freight_crm_facets_v2(jsonb) from public, anon;
grant execute on function public.freight_crm_facets_v2(jsonb) to authenticated, service_role;
commit;

