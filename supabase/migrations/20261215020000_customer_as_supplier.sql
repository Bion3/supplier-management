-- Maintain separate customer and supplier records without broadening their existing RLS.
create or replace function public.add_crm_customer_as_supplier(p_company_id text)
returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
 c public.freight_companies%rowtype;
 supplier_code_value text;
 normalized_name text;
 catalog public.freight_countries%rowtype;
 city_value text;
 email_row public.freight_contacts%rowtype;
 phone_row public.freight_contacts%rowtype;
 inserted_id uuid;
begin
 select * into c from public.freight_companies where id=p_company_id;
 if not found then return 'unavailable'; end if;
 normalized_name:=lower(regexp_replace(trim(c.company_name),'[[:space:][:punct:]]+','','g'));
 if normalized_name='' then return 'invalid_name'; end if;
 supplier_code_value:='CRM-'||md5(c.id);
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('supplier-name:'||normalized_name,0));
 if exists(select 1 from public.suppliers s where s.supplier_code=supplier_code_value or
   lower(regexp_replace(trim(s.company_name),'[[:space:][:punct:]]+','','g'))=normalized_name or
   lower(regexp_replace(trim(s.company_name_en),'[[:space:][:punct:]]+','','g'))=normalized_name) then
  return 'existing';
 end if;
 select * into catalog from public.freight_countries fc where fc.enabled and
  lower(trim(split_part(c.region,'/',1))) in (lower(fc.name_zh),lower(fc.name_en),lower(fc.canonical_name),lower(fc.iso2))
  order by fc.iso2 limit 1;
 if catalog.iso2 is not null and array_length(string_to_array(c.region,'/'),1)=2 then
  city_value:=nullif(left(trim(split_part(c.region,'/',2)),120),'');
 end if;
 select * into email_row from public.freight_contacts e
  where e.company_id=c.id and e.channel='邮箱' and e.status='有效'
    and length(trim(e.value))<=120 and trim(e.value) ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
  order by nullif(trim(e.name),'') is not null desc, e.updated_at desc,e.id limit 1;
 select * into phone_row from public.freight_contacts p
  where p.company_id=c.id and p.channel='电话' and p.status='有效'
    and length(trim(p.value))<=40 and trim(p.value) ~ '^\+?[0-9() .-]{5,40}$'
    and (nullif(trim(email_row.name),'') is null or nullif(trim(p.name),'') is null or trim(p.name)=trim(email_row.name))
  order by (trim(p.name)=trim(email_row.name)) desc nulls last,p.updated_at desc,p.id limit 1;
 insert into public.suppliers(supplier_code,company_name,country,city,region,contact_name,email,phone,address,main_routes,supplier_type,status,source)
 values(supplier_code_value,c.company_name,catalog.canonical_name,city_value,nullif(catalog.business_region,''),
  left(coalesce(nullif(trim(email_row.name),''),nullif(trim(phone_row.name),'')),60),
  nullif(trim(email_row.value),''),nullif(trim(phone_row.value),''),
  case when jsonb_typeof(c.addresses->0)='string' then nullif(left(trim(c.addresses->>0),240),'') end,
  nullif(left(trim(c.current_routes),240),''),'其他','pending','CRM 客户资源')
 on conflict(supplier_code) do nothing
 returning id into inserted_id;
 return case when inserted_id is null then 'existing' else 'added' end;
end;
$$;
revoke all on function public.add_crm_customer_as_supplier(text) from public,anon;
grant execute on function public.add_crm_customer_as_supplier(text) to authenticated;
