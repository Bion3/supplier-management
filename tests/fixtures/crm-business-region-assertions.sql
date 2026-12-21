do $$
declare p jsonb;
begin
 p:=freight_crm_business_page('{"business_region":"IR","region_country":"CN"}',30,30,'page');
 if p->'ids' is distinct from '["CN-rail","aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa","doc","historical","shipment"]'::jsonb
 or p->'filters' is distinct from '{"region_country":"CN"}'::jsonb
 or p->>'offset' is distinct from '30' then
  raise exception 'Iran evidence, deduplication, location or pagination mismatch: %',p;
 end if;
 p:=freight_crm_business_page('{"business_region":"IR"}',0,30,'ids',array['CN-rail','IR-address']);
 if p->'ids' is distinct from '["CN-rail"]'::jsonb or p->>'mode' is distinct from 'ids' then raise exception 'selection mismatch: %',p; end if;
 p:=freight_crm_business_page('{"business_region":"EU"}',0,30,'ids');
 if p->'ids' is distinct from '["EU-rail"]'::jsonb then raise exception 'Europe grouping mismatch: %',p; end if;
 if has_function_privilege('anon','public.freight_crm_business_page(jsonb,integer,integer,text,text[])','execute') then raise exception 'anonymous must not have execute'; end if;
 begin
  perform freight_crm_business_page('{"business_region":"invalid"}',0,30,'ids');
  raise exception 'invalid region must be rejected';
 exception when invalid_parameter_value then null;
 end;
end $$;
