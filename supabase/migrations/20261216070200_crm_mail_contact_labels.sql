-- Read-only availability badge for the current CRM page; send rules and contact data are unchanged.
create or replace function public.freight_crm_page_states(payload jsonb, sorted_ids text[] default null)
returns jsonb language sql stable security invoker set search_path='' set jit='off' as $states$
 with companies as materialized (
   select company, pos
   from jsonb_array_elements(coalesce(payload->'companies','[]'::jsonb)) with ordinality t(company,pos)
 ), contact_flags as materialized (
   select x.company_id,x.status,x.email_allowed,
    length(btrim(x.value))<=254 and btrim(x.value) ~ '^[A-Za-z0-9.!#$%&''*+/=?^_`{|}~-]+@[A-Za-z0-9-]+([.][A-Za-z0-9-]+)+$' as format_ok,
    exists(select 1 from public.freight_contacts d where d.channel='邮箱' and d.email_allowed=false and lower(btrim(d.value))=lower(btrim(x.value))) as blocked
   from public.freight_contacts x join companies co on x.company_id=co.company->>'id'
   where x.channel='邮箱' and btrim(x.value)<>''
 ), contact_state as (
   select f.company_id,case
    when bool_or(f.format_ok and f.status='有效' and f.email_allowed and not f.blocked) then '可联系'
    when bool_or(f.format_ok and f.status='待核实') then '邮箱待核实'
    when bool_or(f.format_ok and f.status='有效') then '停发、退信或未允许联系'
    else '邮箱失效或格式无效' end as reason
   from contact_flags f group by f.company_id
 ), refs as materialized (
   select c.pos,r.ref,r.idx,
     case when jsonb_typeof(r.ref)='object' and (r.ref ? 'lead_id' or r.ref ? 'exhibitor_id')
          then public.freight_crm_enrichment_state(jsonb_build_array(r.ref))
          else 'no_website' end as state
   from companies c
   cross join lateral jsonb_array_elements(coalesce(c.company->'source_refs','[]'::jsonb)) with ordinality r(ref,idx)
 ), grouped as (
   select pos,jsonb_agg(case when jsonb_typeof(ref)='object'
       then ref||jsonb_build_object('_enrichment_state',state) else ref end order by idx) as sources,
     (array_agg(state order by array_position(array['running','uncollected','collected','failed','checked','no_website'],state)))[1] as state
   from refs group by pos
 )
 select jsonb_set(payload,'{companies}',coalesce(jsonb_agg(
   c.company||jsonb_build_object('source_refs',coalesce(g.sources,'[]'::jsonb),
    '_enrichment_state',coalesce(g.state,'no_website'),
    '_mail_contact_reason',case when c.company->>'development_stage'='暂不开发' or (c.company->>'id')~*'^CO-[a-f0-9]{20}$'
      or exists(select 1 from jsonb_array_elements(coalesce(c.company->'source_refs','[]'::jsonb)) q where q->>'source'='landbridge' or q#>>'{}' like 'LANDBRIDGE-%')
      then '暂不开发' else coalesce(m.reason,'没有邮箱') end,
    '_lower_priority',coalesce(g.state in ('collected','checked','failed','running'),false))
   order by array_position(sorted_ids,c.company->>'id'),c.pos
 ),'[]'::jsonb))
 from companies c left join grouped g using(pos) left join contact_state m on m.company_id=c.company->>'id'
$states$;
revoke all on function public.freight_crm_page_states(jsonb,text[]) from public,anon;
grant execute on function public.freight_crm_page_states(jsonb,text[]) to authenticated,service_role;
