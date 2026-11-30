create function public.freight_monthly_price_commit(p_table text,p_rows jsonb)
returns integer language plpgsql security invoker set search_path=public as $$
declare
 item jsonb; parent_id uuid; is_current boolean; affected int:=0;
 cols text; vals text;
begin
 if p_table not in ('freight_fcl_rail_rates','freight_rail_plans','freight_domestic_rates',
  'freight_container_rental_rates','freight_trucking_rates','freight_overseas_delivery_rates')
  or jsonb_typeof(p_rows) is distinct from 'array' then raise exception '无效的成本更新'; end if;
 if jsonb_array_length(p_rows) not between 1 and 1000 then raise exception '请选择 1–1000 条价格';end if;
 if p_table='freight_rail_plans' then
  cols='origin,destination,status,inputs,valid_from,valid_until,supersedes_id';
 elsif p_table='freight_domestic_rates' then
  cols='kind,origin,destination,supplier_id,status,quote,supersedes_id';
 else cols='origin,destination,supplier_id,status,quote,supersedes_id';end if;
 vals=format('select %s from jsonb_populate_record(null::public.%I,$1)',cols,p_table);
 for item in select value from jsonb_array_elements(p_rows) order by value->>'supersedes_id' loop
  parent_id:=(item->>'supersedes_id')::uuid;
  if parent_id is null or item->>'status' is distinct from 'confirmed' then raise exception '无效的价格版本';end if;
  perform pg_advisory_xact_lock(hashtextextended(p_table||parent_id::text,0));
  execute format('select exists(select from public.%1$I where id=$1 and status in (''confirmed'',''draft''))
   and not exists(select from public.%1$I where supersedes_id=$1)',p_table) into is_current using parent_id;
  if not is_current then raise exception '原价已更新，请刷新后重选';end if;
  execute format('insert into public.%I (%s) %s',p_table,cols,vals) using item;
  affected:=affected+1;
 end loop;
 return affected;
end $$;
revoke all on function public.freight_monthly_price_commit(text,jsonb) from public,anon;
grant execute on function public.freight_monthly_price_commit(text,jsonb) to authenticated;
