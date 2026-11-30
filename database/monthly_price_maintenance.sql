create table public.freight_monthly_price_followups (
 month_start date not null check(extract(day from month_start)=1),
 item_key text not null, owner_name text not null default '', follow_date date,
 paused boolean not null default false, primary key(month_start,item_key)
);
alter table public.freight_monthly_price_followups enable row level security;
revoke all on public.freight_monthly_price_followups from anon,public;
grant select,insert,update on public.freight_monthly_price_followups to authenticated;
create policy monthly_cost_staff on public.freight_monthly_price_followups to authenticated
using ((select auth.uid())=any(array['1520a854-1746-4add-af50-6605967bb72f','2c1dc7d7-ecc4-4992-9bca-301877e9cd66']::uuid[]))
with check ((select auth.uid())=any(array['1520a854-1746-4add-af50-6605967bb72f','2c1dc7d7-ecc4-4992-9bca-301877e9cd66']::uuid[]));

create or replace function public.freight_monthly_price_rows(p_month date) returns jsonb
language sql stable security invoker set search_path=public set jit=off as $sql$
with bounds as (select date_trunc('month',p_month)::date lo,
 (date_trunc('month',p_month)+interval '1 month - 1 day')::date hi),
 versions(kind,id,origin,destination,supplier,status,f,u,j,parent,created) as materialized (
select 'fcl',r.id,r.origin,r.destination,coalesce(s.company_name,r.quote->>'supplierLabel','未关联供应商'),r.status,nullif(r.quote->>'validFrom','')::date,nullif(r.quote->>'validUntil','')::date,r.quote,r.supersedes_id,r.created_at from public.freight_fcl_rail_rates r left join public.suppliers s on s.id=r.supplier_id
union all
select 'rail',r.id,r.origin,r.destination,coalesce(r.inputs->'external'->coalesce((r.inputs->>'selected')::int,0)->>'supplierName','自营'),r.status,r.valid_from,r.valid_until,r.inputs,r.supersedes_id,r.created_at from public.freight_rail_plans r
union all
select 'rental',r.id,r.origin,r.destination,coalesce(s.company_name,r.quote->>'supplierLabel','未关联供应商'),r.status,nullif(r.quote->>'validFrom','')::date,nullif(r.quote->>'validUntil','')::date,r.quote,r.supersedes_id,r.created_at from public.freight_container_rental_rates r left join public.suppliers s on s.id=r.supplier_id
union all
select 'trucking',r.id,r.origin,r.destination,coalesce(s.company_name,r.quote->>'supplierLabel','未关联供应商'),r.status,nullif(r.quote->>'validFrom','')::date,nullif(r.quote->>'validUntil','')::date,r.quote,r.supersedes_id,r.created_at from public.freight_trucking_rates r left join public.suppliers s on s.id=r.supplier_id
union all
select r.kind,r.id,r.origin,r.destination,coalesce(s.company_name,r.quote->>'supplierLabel','未关联供应商'),r.status,nullif(r.quote->>'validFrom','')::date,nullif(r.quote->>'validUntil','')::date,r.quote,r.supersedes_id,r.created_at from public.freight_domestic_rates r left join public.suppliers s on s.id=r.supplier_id
union all
select 'delivery',r.id,r.origin,r.destination,coalesce(s.company_name,r.quote->>'supplierLabel','未关联供应商'),r.status,nullif(r.quote->>'validFrom','')::date,nullif(r.quote->>'validUntil','')::date,r.quote,r.supersedes_id,r.created_at from public.freight_overseas_delivery_rates r left join public.suppliers s on s.id=r.supplier_id
), candidates as (
 select v.* from versions v,bounds where v.status<>'inactive' and (v.f is null or v.f<=hi)
 and (v.u is null or v.u>=lo-interval '1 month')
 and not exists(select from versions n where n.kind=v.kind and n.parent=v.id and (n.f is null or n.f<=hi))
), display as (
 select c.*,jsonb_strip_nulls(jsonb_build_object(
 '箱型',j->'container','用箱',j->'equipment','用途',j->'service','班列',j->'trainType',
 '方向',j->'direction','经由',j->'via','范围',j->'scope','装货地',j->'loadingPlace',
 '提箱地',coalesce(j->'pickupPlaces',j->'pickupPlace'),'车型',j->'vehicle',
 '配送',j->'deliveryType','目的场站',coalesce(j->'destinationTerminal',j->'destinationStation'),
 '模板',j->'templateName','变体',j->'serviceVariant','币种',coalesce(j->'currency',j#>'{railUnitCost,currency}'),
 '单位',j->'unit')) specs,
 coalesce(j->>'price',j#>>'{railUnitCost,unit}',j->'external'->coalesce((j->>'selected')::int,0)->>'rate',
 j->>'fixed',concat_ws(' / ',j->>'cbm',j->>'ton')) amount
 from candidates c
)
select coalesce(jsonb_agg(jsonb_build_object(
 'id',id,'kind',kind,'origin',origin,'destination',destination,'supplier',supplier,'status',status,
 'key',md5(jsonb_build_array(kind,origin,destination,supplier,specs)::text),'specs',specs,'amount',amount,
 'f',f,'u',u,'renewed',j ? 'renewal','oldId',coalesce(j#>>'{source,referenceRateId}',j#>>'{renewal,previousId}',parent::text),
 'trainFrom',j#>>'{source,trainFrom}','trainUntil',j#>>'{source,trainUntil}','unreleased',j#>>'{source,unreleasedOnly}',
 'departures',j->'departureDates','note',left(coalesce(j->>'notes',j#>>'{importSource,ticketFeeText}',''),1200),
 'terms',md5(jsonb_build_array(j->'fees',j->'tiers',j->'ratio',j->'minimum',j->'delivery',j->'notes',j->'chargeItems',j->'ticketFeeBands')::text)
 ) order by created,id),'[]') from display
$sql$;
revoke all on function public.freight_monthly_price_rows(date) from public,anon;
grant execute on function public.freight_monthly_price_rows(date) to authenticated;
