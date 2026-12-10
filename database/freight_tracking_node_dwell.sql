-- Aggregate only tracked, comparable node observations. The invoker's existing
-- tracking table RLS also applies through freight_tracking_latest and reports.
create or replace function public.freight_tracking_node_dwell(
 p_start date,p_end date,p_origin text default '',p_operator text default '',
 p_destination text default '',p_query text default ''
) returns jsonb language sql stable security invoker set search_path=public,pg_temp as $node$
 with cohort as materialized (
  select l.id,l.summary,r.detail,l.service_date,least(l.as_of,p_end) as observation_end
  from public.freight_tracking_latest l join public.freight_tracking_reports r on r.id=l.id
  where p_start<=p_end and l.service_date between p_start and p_end
   and (coalesce(p_origin,'')='' or coalesce(l.summary->>'origin','西安')=p_origin)
   and (coalesce(p_operator,'')='' or l.operator=p_operator)
   and (coalesce(p_destination,'')='' or exists(select 1 from jsonb_array_elements(l.summary->'dests') d where d->>'dest'=p_destination))
   and (coalesce(p_query,'')='' or strpos(upper(coalesce(l.summary->>'name','')),upper(p_query))>0
    or exists(select 1 from jsonb_array_elements_text(coalesce(l.summary->'containerNos','[]'::jsonb)) n(v) where strpos(upper(n.v),upper(p_query))>0))
 ), raw_pairs as (
  select id,service_date,observation_end,'kazakh' key,detail->>'borderArrival' arrived,detail->>'borderDeparture' departed from cohort
  union all
  select id,service_date,observation_end,'brest',detail->>'brestArrival',detail->>'brestDeparture' from cohort
  union all
  select c.id,c.service_date,c.observation_end,'mala',b->>'mala',b->>'euDeparture'
  from cohort c cross join lateral jsonb_array_elements(c.detail->'containers') b
  where b->>'dest' not in ('Malaszewicze','未注明') and (coalesce(p_destination,'')='' or b->>'dest'=p_destination)
 ), times as (
  select id,key,service_date,observation_end,
   case when arrived~'^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}$' then arrived::timestamp end arrival,
   case when departed~'^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}$' then departed::timestamp end departure
  from raw_pairs
 ), samples as (
  select id,key,
   case when departure::date<=observation_end and departure>=arrival and departure-arrival<=interval '180 days'
      then extract(epoch from (departure-arrival))/86400 end elapsed,
   departure is null or departure::date>observation_end unconfirmed
  from times where arrival::date between service_date and observation_end
 ), trains as (
  select id,key,percentile_cont(.5) within group(order by elapsed) dwell,
   bool_or(unconfirmed) missing_departure from samples group by id,key
 ), node_summary as (
  select key,count(dwell) sample_count,count(*) filter(where missing_departure) missing_departure_count,
   percentile_cont(.5) within group(order by dwell) median_days,
   case when count(dwell)>=10 then percentile_disc(.8) within group(order by dwell) end p80_days
  from trains group by key
 ), nodes as (select * from (values ('kazakh',1),('brest',2),('mala',3)) n(key,seq))
 select jsonb_agg(jsonb_build_object('key',nodes.key,'sampleCount',coalesce(s.sample_count,0),
  'missingDepartureCount',coalesce(s.missing_departure_count,0),'medianDays',s.median_days,'p80Days',s.p80_days) order by nodes.seq)
 from nodes left join node_summary s using(key);
$node$;
revoke all on function public.freight_tracking_node_dwell(date,date,text,text,text,text) from public,anon;
grant execute on function public.freight_tracking_node_dwell(date,date,text,text,text,text) to authenticated;
