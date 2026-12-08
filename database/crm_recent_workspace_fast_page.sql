-- Recent browsing is explicit; existing unrestricted searches and permissions
-- are unchanged. Uses the existing (created_at desc, id desc) index.
begin;
create or replace function public.freight_crm_recent_workspace(
 p_filters jsonb default '{}'::jsonb,
 p_offset integer default 0,
 p_limit integer default 30,
 p_mode text default 'page'
) returns jsonb
language plpgsql stable security invoker set search_path='' set jit=off set work_mem='16MB'
as $$
declare
 today date := (now() at time zone 'Asia/Shanghai')::date;
 lower_bound timestamptz := ((today-29)::timestamp at time zone 'Asia/Shanghai');
 upper_bound timestamptz := ((today+1)::timestamp at time zone 'Asia/Shanghai');
 ids text[];
 result jsonb;
begin
 if p_mode is null or p_mode not in ('page','ids','stats') or jsonb_typeof(p_filters) is distinct from 'object' then
  raise exception 'invalid recent CRM query' using errcode='22023';
 end if;
 if p_mode='page' and p_filters='{}'::jsonb then
  -- Hydrate only this indexed page. Reuse the current detail projections without
  -- sending the 30 IDs through the generic aggregate-heavy filtering path.
  with page_ids as materialized (
    select c.id
    from public.freight_companies c
    where c.created_at>=lower_bound and c.created_at<upper_bound
    order by c.created_at desc,c.id desc
    limit least(greatest(coalesce(p_limit,30),1),500)
    offset greatest(coalesce(p_offset,0),0)
  ),
  contact_dates as materialized (
    select x.company_id,array_agg(distinct x.added_date order by x.added_date) contact_added_dates
    from (
      select c.company_id,
             min(c.created_at at time zone 'Asia/Shanghai')::date added_date
      from public.freight_contacts c
      where c.company_id in (select id from page_ids)
        and c.channel in ('邮箱','电话')
        and c.status<>'失效'
        and btrim(c.value)<>''
      group by c.company_id,c.channel,
        case when c.channel='邮箱'
          then lower(btrim(c.value))
          else regexp_replace(c.value,'[^0-9+]','','g')
        end
    ) x
    group by x.company_id
  ),
  page_rows as materialized (
    select c.id,c.company_name,c.status,c.role,c.owner,c.industry,c.region,
           c.development_stage,c.is_key_customer,c.current_routes,
           c.historical_routes,c.created_at,c.updated_at,
           coalesce(cd.contact_added_dates,'{}'::date[]) contact_added_dates,
           c.source_refs,false as _lower_priority,fu.next_date
    from page_ids p
    join public.freight_companies c on c.id=p.id
    left join contact_dates cd on cd.company_id=c.id
    left join lateral (
      select f.next_date
      from public.freight_followups f
      where f.company_id=c.id
      order by f.created_at desc,f.id desc
      limit 1
    ) fu on true
  )
  select jsonb_build_object(
    'total',(select count(*) from public.freight_companies where created_at>=lower_bound and created_at<upper_bound),
    'companies',coalesce((select jsonb_agg(to_jsonb(p) order by p.created_at desc,p.id desc) from page_rows p),'[]'::jsonb),
    'followups',coalesce((
      select jsonb_agg(to_jsonb(f) order by f.company_id)
      from (
        select distinct on (x.company_id) x.id,x.company_id,x.next_date,x.created_at
        from public.freight_followups x
        where x.company_id in (select id from page_ids)
        order by x.company_id,x.created_at desc,x.id desc
      ) f
    ),'[]'::jsonb),
    'contacts',coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id',c.id,'company_id',c.company_id,'name',c.name,
          'channel',c.channel,'value',c.value,'status',c.status,
          'email_allowed',c.email_allowed,'mail_groups',c.mail_groups
        ) order by c.id
      )
      from public.freight_contacts c
      where c.company_id in (select id from page_ids)
    ),'[]'::jsonb)
  )
  into result;
  select jsonb_set(result,'{companies}',coalesce(jsonb_agg(
   c||jsonb_build_object(
    'source_refs',(select coalesce(jsonb_agg(case when jsonb_typeof(ref)='object' then ref||jsonb_build_object('_enrichment_state',public.freight_crm_enrichment_state(jsonb_build_array(ref))) else ref end),'[]'::jsonb) from jsonb_array_elements(coalesce(c->'source_refs','[]'::jsonb)) ref),
    '_enrichment_state',public.freight_crm_enrichment_state(c->'source_refs'),
    '_lower_priority',public.freight_crm_enrichment_state(c->'source_refs') in ('collected','checked','failed','running'))
   order by ord),'[]'::jsonb)) into result
  from jsonb_array_elements(result->'companies') with ordinality x(c,ord);
  return result;
 end if;

 select coalesce(array_agg(c.id order by c.created_at desc,c.id desc),'{}'::text[]) into ids
 from public.freight_companies c where c.created_at>=lower_bound and c.created_at<upper_bound;
 if p_mode='ids' and p_filters='{}'::jsonb then
  return jsonb_build_object('total',cardinality(ids),'ids',to_jsonb(ids));
 end if;
 return public.freight_crm_page(p_filters,p_offset,p_limit,p_mode,ids);
end;
$$;
revoke all on function public.freight_crm_recent_workspace(jsonb,integer,integer,text) from public,anon;
grant execute on function public.freight_crm_recent_workspace(jsonb,integer,integer,text) to authenticated;
commit;
