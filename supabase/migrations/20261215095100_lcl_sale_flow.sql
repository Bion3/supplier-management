-- Keep strict numeric/date checks; publish conditional LCL as a unit-rate-only reference.
-- Allow independent procurement sources on the same lane, keeping source-level overlap protection.
CREATE OR REPLACE FUNCTION public.freight_check_public_sale_activation()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  snap jsonb;
  source_id text;
  biz_date date := (now() at time zone 'Asia/Shanghai')::date;
begin
  if tg_op = 'UPDATE' and old.status = 'active' then
    if new.status <> 'inactive'
      or (to_jsonb(new) - array['status','updated_at']) <> (to_jsonb(old) - array['status','updated_at']) then
      raise exception 'Published price is immutable; archive it and publish a new version';
    end if;
    new.updated_at := now();
    return new;
  end if;
  if new.status <> 'active' then
    new.approved_at := null;
    new.approved_by := null;
    return new;
  end if;
  if tg_op <> 'UPDATE' or old.status <> 'draft' or auth.uid() is null then
    raise exception 'Explicit staff publication of a draft is required';
  end if;
  if new.display_kind is null or new.shipment_fee is null
    or new.valid_from is null or new.valid_until is null or new.valid_until < biz_date
    or new.source_snapshot_id is null or new.service_scope not in ('station','port_to_port')
    or new.station is distinct from new.origin or btrim(new.origin)='' or btrim(new.destination)=''
    or new.currency<>'USD' or 'NaN' in (new.unit_price_low::text,new.unit_price_high::text,new.minimum_charge::text,new.shipment_fee::text,coalesce(new.ratio::text,'')) or new.unit_price_low<=0 or new.unit_price_high<new.unit_price_low then
    raise exception 'Missing publication scope, valid dates, monetary fields or costing snapshot';
  end if;
  select jsonb_build_object('inputs',s.inputs,'result',s.result) into snap
    from public.freight_cost_snapshots s where s.id=new.source_snapshot_id;
  source_id := snap->'inputs'->>'sourceId';
  if snap->'result'->>'complete' is distinct from 'true' or (snap->'result'->>'feeTermsChecked' is distinct from 'true' and not (new.display_kind='reference' and (new.transport='fcl' or (new.transport='lcl' and coalesce(new.pricing_meta->>'lclRateOnly','false')='true')))) or source_id is null
    or snap->'inputs'->>'transport' is distinct from new.transport
    or snap->'inputs'->>'origin' is distinct from new.origin
    or snap->'inputs'->>'destination' is distinct from new.destination then
    raise exception 'Approved procurement and a complete linked costing snapshot are required';
  end if;
  if new.transport='fcl' then
    if new.equipment is null or not coalesce(new.container in ('20GP','40HQ','45HQ'),false) or new.unit<>'container'
       or not exists (
        select 1 from public.freight_fcl_rail_rates r
        where r.id::text=source_id and r.status='confirmed'
         and r.origin=new.origin and r.destination=new.destination
         and r.quote->>'equipment'=new.equipment
         and ((r.quote->>'scope'='站到站' and coalesce(r.quote->>'manualPricingOnly','false')='false' and snap->'result'->>'feeTermsChecked'='true')
          or (new.display_kind='reference' and r.quote->>'scope'='站到站（仅人工核价）' and r.quote->>'currency'='USD' and r.quote->>'unit'='柜'))
         and coalesce(r.quote->>'unreleasedOnly','false')='false'
         and nullif(r.quote->>'trainFrom','') is null and nullif(r.quote->>'trainUntil','') is null
         and coalesce(r.quote->'departures','[]'::jsonb) in ('[]'::jsonb,'null'::jsonb)
         and (case r.quote->>'container' when '20尺' then '20GP' when '45尺' then '45HQ' else r.quote->>'container' end)=new.container
         and (r.quote->>'validFrom') ~ '^20[0-9]{2}-[0-9]{2}-[0-9]{2}$'
         and (r.quote->>'validUntil') ~ '^20[0-9]{2}-[0-9]{2}-[0-9]{2}$'
         and new.valid_from::text>=r.quote->>'validFrom' and new.valid_until::text<=r.quote->>'validUntil'
         and not exists(select 1 from public.freight_fcl_rail_rates n where n.supersedes_id=r.id and n.status<>'draft')
       ) then raise exception 'FCL requires an eligible matching procurement version, exact COC/SOC, box and dates'; end if;
  elsif new.transport='lcl' then
    if new.equipment is not null or new.container is not null or new.ratio is null or new.ratio<=0 or new.unit<>'billable_cbm'
       or not exists (
        select 1 from public.freight_rail_plans r where r.id::text=source_id and r.status='confirmed'
         and r.origin=new.origin and r.destination=new.destination
         and (coalesce(r.inputs->>'manualPricingOnly','false')='false' or (new.display_kind='reference' and coalesce(new.pricing_meta->>'lclRateOnly','false')='true'))
         and coalesce(r.inputs->>'unreleasedOnly','false')='false'
         and nullif(r.inputs->>'trainFrom','') is null and nullif(r.inputs->>'trainUntil','') is null
         and coalesce(r.inputs->'departures','[]'::jsonb) in ('[]'::jsonb,'null'::jsonb)
         and r.inputs->'railUnitCost'->>'complete'='true'
         and coalesce(r.inputs->'railUnitCost'->'pending','[]'::jsonb)='[]'::jsonb
         and r.inputs->'railUnitCost'->>'currency'='USD'
         and case when (r.inputs->'railUnitCost'->>'ratio') ~ '^[0-9]+(\.[0-9]+)?$'
                  then (r.inputs->'railUnitCost'->>'ratio')::numeric=new.ratio else false end
         and new.valid_from>=r.valid_from and new.valid_until<=r.valid_until
         and not exists(select 1 from public.freight_rail_plans n where n.supersedes_id=r.id and n.status<>'draft')
       ) then raise exception 'LCL requires an eligible complete procurement version and matching validity'; end if;
  else raise exception 'Unsupported shipment type'; end if;
  -- Serialize overlapping publications for the same lane and equipment.
  perform pg_advisory_xact_lock(hashtextextended(concat_ws('|',public.freight_public_sale_place(new.origin),public.freight_public_sale_place(new.destination),
    new.transport,coalesce(new.container,''),coalesce(new.equipment,'')),0));
  if exists (
   select 1 from public.freight_public_quotes q
   where q.id<>new.id and q.status='active' and q.approved_at is not null
    and public.freight_public_sale_place(q.origin)=public.freight_public_sale_place(new.origin) and public.freight_public_sale_place(q.destination)=public.freight_public_sale_place(new.destination)
    and q.transport=new.transport and q.container is not distinct from new.container
    and q.equipment is not distinct from new.equipment
    and (select s.inputs->>'sourceId' from public.freight_cost_snapshots s where s.id=q.source_snapshot_id) is not distinct from source_id
    and q.valid_from<=new.valid_until and q.valid_until>=new.valid_from
  ) then raise exception '% → %：同一采购版本已有重叠的官网有效期',new.origin,new.destination; end if;
  new.approved_at := now();
  new.approved_by := auth.uid();
  new.updated_at := now();
  return new;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.freight_publish_table_selling_prices(p_kind text, p_quotes jsonb)
 RETURNS TABLE(published_count integer, scheduled_count integer, unchanged_count integer)
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  indicative boolean; req record; r record; prior record; cfg record;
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
   indicative:=(p_kind='fcl_rail' and coalesce(a->>'scope','')='站到站（仅人工核价）')
     or (p_kind='lcl_plan' and (coalesce(a->>'manualPricingOnly','false')='true'
       or coalesce(a->>'scope','') like '%仅人工核价%'
       or coalesce(a->>'notes','') ~ '另计|另收|单询|另询|费用待|待确认|需确认|待填|仅人工|限班次|尚未放箱'));
   if a is null or (not indicative and coalesce(a->>'manualPricingOnly','false')<>'false') or coalesce(a->>'unreleasedOnly','false')<>'false'
      or nullif(a->>'trainFrom','') is not null or nullif(a->>'trainUntil','') is not null
      or coalesce(a->'departures','[]'::jsonb) not in ('[]'::jsonb,'null'::jsonb)
      or (not indicative and coalesce(a->>'notes','') ~ '另计|另收|单询|另询|费用待|待确认|需确认|待填|仅人工|限班次|尚未放箱') then
    raise exception '% → %：人工核价或费用条件未核清',r.origin,r.destination;
   end if;
   minimum:=0;ticket:=0;ratio_value:=null;box:=null;equipment_code:=null;
   if p_kind='fcl_rail' then
    if (not indicative and a->>'scope' is distinct from '站到站') or a->>'currency' is distinct from 'USD'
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
   select q.id,q.unit_price_low,q.unit_price_high,q.shipment_fee,q.minimum_charge,q.ratio,q.display_kind,q.pricing_meta into prior
    from public.freight_public_quotes q where q.status='active'
     and q.pricing_meta->>'priceSource'='cost_table' and q.pricing_meta->>'sourceKind'=p_kind
     and q.pricing_meta->>'sourceId'=req.id::text and q.valid_from=start_day and q.valid_until=end_day;
   if prior.id is not null and prior.unit_price_low=amount and prior.unit_price_high=amount and prior.shipment_fee=ticket
       and prior.minimum_charge=minimum and prior.ratio is not distinct from ratio_value
       and prior.display_kind=(case when indicative then 'reference' else 'sale' end)
       and (p_kind<>'lcl_plan' or coalesce(prior.pricing_meta->>'lclRateOnly','false')=(indicative::text)) then
     unchanged:=unchanged+1;continue;
   end if;
   -- Same source/version only. Independently published overlapping quotes remain protected by the existing trigger.
   if prior.id is not null then update public.freight_public_quotes set status='inactive' where id=prior.id; end if;
   insert into public.freight_cost_snapshots(route,inputs,result) values(
      r.origin||' → '||r.destination,
      jsonb_build_object('sourceId',req.id,'origin',r.origin,'destination',r.destination,'transport',transport_code,'fixed',fixed,'percent',percent),
      jsonb_build_object('complete',true,'feeTermsChecked',not indicative,'cost',purchase)) returning id into snapshot;
   quote_kind:=case transport_code when 'fcl' then 'container' else 'billable_cbm' end;
   insert into public.freight_public_quotes(origin,station,destination,transport,service_scope,container,equipment,
     currency,unit,unit_price_low,unit_price_high,minimum_charge,shipment_fee,ratio,valid_from,valid_until,display_kind,status,pricing_meta,source_snapshot_id)
   values(r.origin,r.origin,r.destination,transport_code,'port_to_port',box,equipment_code,'USD',quote_kind,amount,amount,
     minimum,ticket,ratio_value,start_day,end_day,case when indicative then 'reference' else 'sale' end,'draft',jsonb_build_object('trainType',case when p_kind='fcl_rail' and a->>'trainType' in ('快线','普线','时刻表') then a->>'trainType' end,'sourceId',req.id,'sourceKind',p_kind,'priceSource','cost_table','feeTermsChecked',not indicative)||
       case when p_kind='lcl_plan' and indicative then jsonb_build_object('lclRateOnly',true) else '{}'::jsonb end,snapshot)
   returning id into draft;
   update public.freight_public_quotes set status='active' where id=draft;
   if not found then raise exception '没有发布权限'; end if;
   published:=published+1;if start_day>biz_date then future:=future+1;end if;
  end loop;
  return query select published,future,unchanged;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.freight_website_approved_quotes(p_transport text, p_origin text DEFAULT NULL::text, p_destination text DEFAULT NULL::text)
 RETURNS TABLE(id uuid, origin text, station text, destination text, transport text, service_scope text, container text, equipment text, currency text, unit text, unit_price_low numeric, unit_price_high numeric, minimum_charge numeric, ratio numeric, shipment_fee numeric, valid_from date, valid_until date, status text, public_note text, rate_only boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select q.id,q.origin,q.station,q.destination,q.transport,q.service_scope,q.container,q.equipment,q.currency,
  q.unit,q.unit_price_low,q.unit_price_high,q.minimum_charge,q.ratio,q.shipment_fee,q.valid_from,q.valid_until,
  case q.display_kind when 'reference' then 'indicative' else 'active' end,
  (case when q.transport='fcl' and q.pricing_meta->>'trainType' in ('普线','快线','时刻表') then (q.pricing_meta->>'trainType')||' · ' else '' end) ||
  case when q.display_kind='reference' and q.transport='fcl' then '站到站参考价，附加费、配对和订舱条件待确认。 Indicative only; confirm surcharges, pairing and booking conditions.'
  when q.display_kind='reference' and q.transport='lcl' and q.pricing_meta->>'lclRateOnly'='true' then '仅供参考的铁路每计费方单价，不是整票价；附加费和订舱条件需确认。 Indicative rail unit rate only; confirm surcharges and booking terms.'
  else '仅含已确认的铁路站到站费用，不含门点提货、报关、境外配送及未列明服务。 Rail station-to-station only; pickup, customs, delivery and unlisted services excluded.'::text end,
  (q.transport='lcl' and q.display_kind='reference' and coalesce(q.pricing_meta->>'lclRateOnly','false')='true')
 from public.freight_public_quotes q
 where q.status='active' and q.approved_at is not null and q.approved_by is not null
   and q.display_kind in ('sale','reference') and q.shipment_fee is not null
   and q.valid_from<=(now() at time zone 'Asia/Shanghai')::date
   and q.valid_until>=(now() at time zone 'Asia/Shanghai')::date
   and (p_transport is null or q.transport=p_transport)
   and (p_origin is null or public.freight_public_sale_place(q.origin)=p_origin)
   and (p_destination is null or public.freight_public_sale_place(q.destination)=p_destination);
$function$
;
