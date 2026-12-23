-- Page-scoped successful non-test send history; RLS and mail-team membership retained.
CREATE OR REPLACE FUNCTION public.freight_crm_page_states(payload jsonb, sorted_ids text[] DEFAULT NULL::text[])
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
 SET jit TO 'off'
AS $function$
 with companies as materialized (
   select company, pos
   from jsonb_array_elements(coalesce(payload->'companies','[]'::jsonb)) with ordinality t(company,pos)
 ), page_ids as materialized (
   select company->>'id' id from companies
 ), mail_access as materialized (
   select exists(select 1 from public.freight_mail_access a where a.user_id=(select auth.uid())) allowed
 ), page_emails as materialized (
   select distinct x.company_id,lower(btrim(x.value)) email
   from page_ids p join public.freight_contacts x on x.company_id=p.id
   cross join mail_access a where a.allowed and x.channel='邮箱' and nullif(btrim(x.value),'') is not null
 ), mail_sent_rows as materialized (
   -- Scope history to the hydrated page. Keep company-linked history even if
   -- the original contact was removed; attribute only unlinked rows by email.
   select m.company_id,m.sent_at
   from page_ids p join public.freight_mail_messages m on m.company_id=p.id
   cross join mail_access a where a.allowed and m.status='sent' and m.purpose<>'测试'
   union all
   select e.company_id,m.sent_at
   from page_emails e join public.freight_mail_messages m on lower(btrim(m.recipient))=e.email
   where m.company_id is null and m.status='sent' and m.purpose<>'测试'
 ), mail_sent_summary as materialized (
   select company_id,max(sent_at) last_sent_at,true as has_sent
   from mail_sent_rows group by company_id
 ), contact_state as materialized (
   select * from public.freight_crm_mail_company_states(array(select company->>'id' from companies))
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
    '_mail_contact_reason',coalesce(m.mail_state,'无邮箱'),
    '_mail_history_visible',a.allowed,
    '_mail_has_sent',case when a.allowed then coalesce(h.has_sent,false) end,
    '_mail_last_sent_at',case when a.allowed then h.last_sent_at end,
    '_lower_priority',coalesce(g.state in ('collected','checked','failed','running'),false))
   order by array_position(sorted_ids,c.company->>'id'),c.pos
 ),'[]'::jsonb))
 from companies c cross join mail_access a left join grouped g using(pos)
 left join contact_state m on m.company_id=c.company->>'id'
 left join mail_sent_summary h on h.company_id=c.company->>'id'
$function$;
