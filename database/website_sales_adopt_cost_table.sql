-- After unified_approved_sales_quotes. Installing does not publish any price.
create or replace function public.freight_publish_table_selling_prices(p_kind text,p_quotes jsonb)
returns table(published_count integer,scheduled_count integer,unchanged_count integer)
language plpgsql security invoker set search_path='' as $$
declare
  req record; r record; prior record; cfg record;
  transport_code text; field_key text; a jsonb; quote_kind text; box text; equipment_code text;
  start_day date; end_day date; biz_date date := (now() at time zone 'Asia/Shanghai')::date;
  purchase numeric; ratio_value numeric; fixed numeric; percent numeric; amount numeric; minimum numeric; ticket numeric;
  snapshot uuid; draft uuid;
  published integer:=0; future integer:=0; unchanged integer:=0;
begin
  if auth.uid() is null then raise exception '请先登录'; end if;
  if p_kind is null or p_kind not in ('fcl_rail','lcl_plan') or p_quotes is null or jsonb_typeof(p_quotes)<>'array' then
    raise exception '只支持铁路整柜、拼箱销售价'; end if;
  if jsonb_array_length(p_quotes) not between 1 and 500 then raise exception '每批 1–500 条'; end if;
  if (select count(distinct v.id) from jsonb_to_recordset(p_quotes) as v(id uuid))<>jsonb_array_length(p_quotes) then
    raise exception '报价清单有重复或空记录'; end if;
  transport_code:=case p_kind when 'fcl_rail' then 'fcl' else 'lcl' end;
  field_key:=case p_kind when 'fcl_rail' then 'price' else 'unit' end;
  for req in select * from jsonb_to_recordset(p_quotes) as v(id uuid,updated_at timestamptz,website_amount numeric) order by id loop
   if p_kind='fcl_rail' then
    select q.id,q.origin,q.destination,q.status,q.quote as terms,null::date as vfrom,null::date as vuntil into r
      from public.freight_fcl_rail_rates q where q.id=req.id;
   else
    select q.id,q.origin,q.destination,q.status,q.inputs as terms,q.valid_from as vfrom,q.valid_until as vuntil into r
      from public.freight_rail_plans q where q.id=req.id;
   end if;
   if not found or r.status<>'confirmed' then raise exception '采购记录已变化或未启用，未同步任何报价'; end if;
   a:=r.terms;
   if a is null or coalesce(a->>'manualPricingOnly','false')<>'false' or coalesce(a->>'unreleasedOnly','false')<>'false'
      or nullif(a->>'trainFrom','') is not null or nullif(a->>'trainUntil','') is not null
      or coalesce(a->'departures','[]'::jsonb) not in ('[]'::jsonb,'null'::jsonb)
      or coalesce(a->>'notes','') ~ '另计|另收|单询|另询|费用待|待确认|需确认|待填|仅人工|限班次|尚未放箱' then
    raise exception '% → %：人工核价或费用条件未核清',r.origin,r.destination;
   end if;
   minimum:=0;ticket:=0;ratio_value:=null;box:=null;equipment_code:=null;
   if p_kind='fcl_rail' then
    if a->>'scope' is distinct from '站到站' or a->>'currency' is distinct from 'USD'
       or coalesce(a->'fees','[]'::jsonb) not in ('[]'::jsonb,'null'::jsonb)
       or coalesce(a->>'unit','') not in ('柜',coalesce(a->>'container',''))
       or coalesce(a->>'price','') !~ '^[0-9]+(\.[0-9]+)?$' then
      raise exception '% → %：不是费用完整的美元站到站整柜价',r.origin,r.destination;
    end if;
    purchase:=(a->>'price')::numeric;
    start_day:=nullif(a->>'validFrom','')::date; end_day:=nullif(a->>'validUntil','')::date;
    equipment_code:=a->>'equipment';
    box:=case a->>'container' when '20尺' then '20GP' when '45尺' then '45HQ' else a->>'container' end;
    if coalesce(equipment_code,'') not in ('COC','SOC') or coalesce(box,'') not in ('20GP','40HQ','45HQ') then
      raise exception '% → %：箱型或用箱方式未明确',r.origin,r.destination;
    end if;
   else
    a:=a->'railUnitCost';
    if a->>'complete' is distinct from 'true' or a->>'currency' is distinct from 'USD'
       or coalesce(a->'pending','[]'::jsonb)<>'[]'::jsonb
       or coalesce(a->>'unit','') !~ '^[0-9]+(\.[0-9]+)?$'
       or coalesce(a->>'ratio','') !~ '^[0-9]+(\.[0-9]+)?$'
       or coalesce(a->>'minimum','') !~ '^[0-9]+(\.[0-9]+)?$'
       or coalesce(a->>'fees','') !~ '^[0-9]+(\.[0-9]+)?$' then
      raise exception '% → %：拼箱计费、最低运费或每票费还需核实',r.origin,r.destination;
    end if;
    purchase:=(a->>'unit')::numeric; ratio_value:=(a->>'ratio')::numeric;
    minimum:=(a->>'minimum')::numeric; ticket:=(a->>'fees')::numeric;
    start_day:=r.vfrom;end_day:=r.vuntil;
   end if;
   if start_day is null or end_day is null or end_day<biz_date or end_day<start_day or purchase<=0
      or (transport_code='lcl' and ratio_value<=0) then
      raise exception '% → %：缺少有效期或价格已经过期',r.origin,r.destination;
   end if;
   select s.updated_at,s.operation_fees,s.operation_percentages into cfg
    from public.freight_purchase_selling_prices s where s.source_kind=p_kind and s.source_id=req.id;
   if cfg.updated_at is distinct from req.updated_at then raise exception '操作费已变化，请刷新再同步'; end if;
   fixed:=coalesce((cfg.operation_fees->>field_key)::numeric,0);
   percent:=coalesce((cfg.operation_percentages->>field_key)::numeric,10);
   amount:=round(round(purchase+round(fixed+purchase*percent/100,4),4),2);
   if percent<0 or percent>300 or fixed<0 or amount<=0 or 'NaN' in (fixed::text,percent::text,amount::text)
      or amount is distinct from req.website_amount then raise exception '卖价与表中预览不一致；请刷新确认后再同步'; end if;
   perform pg_advisory_xact_lock(hashtextextended(concat_ws('|',public.freight_public_sale_place(r.origin),
      public.freight_public_sale_place(r.destination),transport_code,coalesce(box,''),coalesce(equipment_code,'')),0));
   select q.id,q.unit_price_low,q.unit_price_high,q.shipment_fee,q.minimum_charge,q.ratio into prior
    from public.freight_public_quotes q where q.status='active'
     and q.pricing_meta->>'priceSource'='cost_table' and q.pricing_meta->>'sourceKind'=p_kind
     and q.pricing_meta->>'sourceId'=req.id::text and q.valid_from=start_day and q.valid_until=end_day;
   if prior.id is not null and prior.unit_price_low=amount and prior.unit_price_high=amount and prior.shipment_fee=ticket
       and prior.minimum_charge=minimum and prior.ratio is not distinct from ratio_value then
     unchanged:=unchanged+1;continue;
   end if;
   -- Same source/version only. Independently published overlapping quotes remain protected by the existing trigger.
   if prior.id is not null then update public.freight_public_quotes set status='inactive' where id=prior.id; end if;
   insert into public.freight_cost_snapshots(route,inputs,result) values(
      r.origin||' → '||r.destination,
      jsonb_build_object('sourceId',req.id,'origin',r.origin,'destination',r.destination,'transport',transport_code,'fixed',fixed,'percent',percent),
      jsonb_build_object('complete',true,'feeTermsChecked',true,'cost',purchase)) returning id into snapshot;
   quote_kind:=case transport_code when 'fcl' then 'container' else 'billable_cbm' end;
   insert into public.freight_public_quotes(origin,station,destination,transport,service_scope,container,equipment,
     currency,unit,unit_price_low,unit_price_high,minimum_charge,shipment_fee,ratio,valid_from,valid_until,display_kind,status,pricing_meta,source_snapshot_id)
   values(r.origin,r.origin,r.destination,transport_code,'port_to_port',box,equipment_code,'USD',quote_kind,amount,amount,
     minimum,ticket,ratio_value,start_day,end_day,'sale','draft',jsonb_build_object('sourceId',req.id,'sourceKind',p_kind,'priceSource','cost_table','feeTermsChecked',true),snapshot)
   returning id into draft;
   update public.freight_public_quotes set status='active' where id=draft;
   if not found then raise exception '没有发布权限'; end if;
   published:=published+1;if start_day>biz_date then future:=future+1;end if;
  end loop;
  return query select published,future,unchanged;
end;
$$;
revoke all on function public.freight_publish_table_selling_prices(text,jsonb) from public,anon,authenticated;
grant execute on function public.freight_publish_table_selling_prices(text,jsonb) to authenticated;
