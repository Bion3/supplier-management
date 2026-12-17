-- Evidence-driven CRM country/city filters; keep raw CRM locations intact.
create or replace function public.freight_crm_country_terms(p_country text)
returns text[] language sql stable set search_path = '' as $$
 select array(
  select distinct lower(btrim(s)) from unnest(
   array[k.iso2,k.iso3,k.name_zh,k.name_en,k.canonical_name]||coalesce(k.aliases,'{}'::text[])||
   case k.iso2 when 'DE' then array['Deutschland','德國']
    when 'CN' then array['中国大陆','中國','中国内地','浙江省','浙江','广东省','广东','江苏省','江苏','上海市','上海','北京市','北京','重庆市','重庆','天津市','天津','山东省','河南省','湖北省','湖南省','四川省','福建省','安徽省','江西省','河北省','陕西省','辽宁省','山西省','黑龙江省','吉林省','云南省','贵州省','甘肃省','青海省','海南省','内蒙古自治区','广西壮族自治区','宁夏回族自治区','新疆维吾尔自治区','西藏自治区']
    when 'PL' then array['Polska','波蘭'] when 'RU' then array['Russian Federation','俄羅斯']
    when 'US' then array['USA','United States of America'] when 'GB' then array['UK','Great Britain']
    when 'CZ' then array['Czech Republic','Česko'] else '{}'::text[] end
  ) s where nullif(btrim(s),'') is not null
 ) from public.freight_countries k where k.iso2=upper(btrim(p_country)) and k.enabled
$$;

create or replace function public.freight_crm_country_matches(location text, terms text[])
returns boolean language sql immutable set search_path = '' as $$
 select case when cardinality(terms)>0 and location<>'' then exists(
  select 1 from regexp_split_to_table(lower(location),'[[:space:]]*[/,，／|·][[:space:]]*') piece
  where btrim(piece)=any(terms)
 ) else false end
$$;

create or replace function public.freight_crm_city_matches(location text, terms text[])
returns boolean language sql immutable set search_path = '' as $$
 select coalesce(location,'')<>'' and lower(location) !~ '(^|[,／/][[:space:]]*)(greater[[:space:]]+)?[^,/]+[[:space:]]+(area|metropolitan area|metro area)([[:space:]]*[,／/]|$)'
 and location !~ '(都市圈|周边|周邊|大区|大區)'
 and public.freight_crm_region_matches(location,terms)
$$;

create or replace function public.freight_crm_location_ids(p_country text,p_city text,p_ids text[] default null)
returns text[] language sql stable set search_path = '' as $$
 with args as materialized (
  select public.freight_crm_country_terms(p_country) ct,public.freight_crm_region_terms(p_city) city_terms
 ), candidates as (
  select c.id from public.freight_companies c cross join args a
  where (p_ids is null or c.id=any(p_ids))
   and public.freight_crm_country_matches(c.region,a.ct)
   and (nullif(p_city,'') is null or public.freight_crm_city_matches(c.region,a.city_terms))
  union
  select c.id from public.freight_exhibitors e join public.freight_companies c on c.id=e.crm_company_id cross join args a
  where (p_ids is null or c.id=any(p_ids)) and e.status<>'失效'
   and public.freight_crm_country_matches(e.country,a.ct)
   and (nullif(p_city,'') is null or public.freight_crm_city_matches(e.city,a.city_terms))
 )
 select coalesce(array_agg(id),'{}'::text[]) from candidates
$$;

-- City options contain place names only, from existing accessible records.
create or replace function public.freight_crm_city_options(p_country text)
returns jsonb language sql stable set search_path = '' as $$
 with args as materialized(select public.freight_crm_country_terms(p_country) ct),
 choices as (
  select btrim(e.city) city from public.freight_exhibitors e join public.freight_companies c on c.id=e.crm_company_id cross join args a
  where e.status<>'失效' and public.freight_crm_country_matches(e.country,a.ct)
  union all
  select btrim(split_part(split_part(c.region,'/',2),',',1)) city
  from public.freight_companies c cross join args a
  where public.freight_crm_country_matches(c.region,a.ct) and public.freight_crm_country_matches(btrim(split_part(c.region,'/',1)),a.ct)
 ), dedup as (
  select min(city) city,count(*) n from choices cross join args where length(city) between 2 and 70
  and not public.freight_crm_country_matches(city,args.ct)
  and public.freight_crm_city_matches(city,array['']::text[])
  group by lower(city) order by n desc,min(city) limit 250
 )
 select coalesce(jsonb_agg(city order by n desc,city),'[]'::jsonb) from dedup
$$;

revoke all on function public.freight_crm_country_terms(text),public.freight_crm_country_matches(text,text[]),public.freight_crm_city_matches(text,text[]),public.freight_crm_location_ids(text,text,text[]),public.freight_crm_city_options(text) from public,anon;
grant execute on function public.freight_crm_country_terms(text),public.freight_crm_country_matches(text,text[]),public.freight_crm_city_matches(text,text[]),public.freight_crm_location_ids(text,text,text[]),public.freight_crm_city_options(text) to authenticated,service_role;

do $location_patch$
declare body text;
begin
 body:=pg_get_functiondef('public.freight_crm_page(jsonb,integer,integer,text,text[])'::regprocedure);
 if md5(body)<>'16760fa14a8232ef2d26fe8d7ca287cd' then raise exception 'Unexpected freight_crm_page definition; review migration'; end if;
 body:=replace(body,E'\nbegin\n',E'\nbegin\n' || $hook$ if p_mode in ('page','ids') and coalesce(p_filters->>'region_country','')<>'' then
   p_ids:=public.freight_crm_location_ids(p_filters->>'region_country',nullif(left(btrim(p_filters->>'region_city'),120),''),p_ids);
 end if;
$hook$);
 execute body;
end
$location_patch$;
