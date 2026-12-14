create or replace function public.freight_verify_fcl_prices(p_rows jsonb,p_basis text)
returns jsonb language plpgsql security invoker set search_path='' as $verify$
declare
 item record;
 r public.freight_fcl_rail_rates;
 cfg public.freight_purchase_selling_prices;
 q jsonb;
 new_id uuid;
 result jsonb:='[]';
begin
 if auth.uid() is null or coalesce(length(btrim(p_basis)),0) not between 2 and 300 then
  raise exception '请登录并填写核实依据';
 end if;
 if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) not between 1 and 500 then
  raise exception '每次核实 1 至 500 条';
 end if;
 for item in select * from jsonb_to_recordset(p_rows) as x(id uuid,updated_at timestamptz,website_amount numeric) order by id loop
  select * into strict r from public.freight_fcl_rail_rates where id=item.id;
  q:=r.quote;
  if r.status is distinct from 'confirmed' or r.supplier_id is null
   or q->>'scope' is distinct from '站到站（仅人工核价）'
   or q->>'currency' is distinct from 'USD' or q->>'unit' is distinct from '柜'
   or coalesce(q->>'container','') not in ('20GP','40HQ','45HQ','20尺','45尺')
   or coalesce(q->>'equipment','') not in ('SOC','COC')
   or coalesce(q->>'price','') !~ '^[0-9]+([.][0-9]+)?$' or (q->>'price')::numeric<=0
   or coalesce(q->>'unreleasedOnly','false')<>'false'
   or nullif(q->>'trainFrom','') is not null or nullif(q->>'trainUntil','') is not null
   or coalesce(q->'departures','[]') not in ('[]'::jsonb,'null'::jsonb)
   or coalesce(q->'fees','[]') not in ('[]'::jsonb,'null'::jsonb)
   or q->>'validFrom' is null or q->>'validUntil' is null
   or (q->>'validUntil')::date<greatest((now() at time zone 'Asia/Shanghai')::date,(q->>'validFrom')::date)
   or exists(select 1 from public.freight_fcl_rail_rates where supersedes_id=r.id) then
   raise exception '% → % 不符合核实条件或已有新版本，请刷新',r.origin,r.destination;
  end if;
  select * into cfg from public.freight_purchase_selling_prices where source_kind='fcl_rail' and source_id=r.id for update;
  if cfg.updated_at is distinct from item.updated_at or item.website_amount is distinct from
   round(round((q->>'price')::numeric+round(coalesce((cfg.operation_fees->>'price')::numeric,0)
   +(q->>'price')::numeric*coalesce((cfg.operation_percentages->>'price')::numeric,10)/100,4),4),2)
  then raise exception '卖价已变化，请刷新后重新核实'; end if;
  insert into public.freight_fcl_rail_rates(origin,destination,supplier_id,status,supersedes_id,quote)
  values(r.origin,r.destination,r.supplier_id,'confirmed',r.id,q||jsonb_build_object(
    'scope','站到站','manualPricingOnly',false,'referenceOnly',false,
    'notes','已核实站到站费用及订舱条件，核实依据与原备注见核实记录。',
    'verification',jsonb_build_object('basis',btrim(p_basis),'by',auth.uid(),'at',now(),'previousNotes',q->>'notes','sourceId',r.id)
  )) returning id into new_id;
  if cfg.source_id is not null then
   insert into public.freight_purchase_selling_prices(source_kind,source_id,currency,operation_fees,operation_percentages)
   values('fcl_rail',new_id,cfg.currency,cfg.operation_fees,cfg.operation_percentages);
  end if;
  result:=result||jsonb_build_array(new_id);
 end loop;
 return result;
end $verify$;
revoke all on function public.freight_verify_fcl_prices(jsonb,text) from public,anon;
grant execute on function public.freight_verify_fcl_prices(jsonb,text) to authenticated;