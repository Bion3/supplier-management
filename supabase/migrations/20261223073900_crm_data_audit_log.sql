-- Forward-only, transactional audit of key business tables.
-- Private schema: only the trigger and authorized read RPC can access the log.
create schema if not exists audit_private;
revoke all on schema audit_private from public,anon,authenticated;

create table if not exists audit_private.viewers (
 user_id uuid primary key
);
-- Seed only existing internal staff who already have access across the audited modules.
-- This is a fixed viewer roster, not an automatic grant to future mail accounts.
insert into audit_private.viewers(user_id)
select a.user_id from public.freight_mail_access a
where (
 select count(distinct p.tablename) from pg_catalog.pg_policies p
 where p.schemaname='public' and p.tablename in (
  'freight_companies','suppliers','freight_fcl_rail_rates','freight_public_quotes',
  'freight_purchase_selling_prices','freight_booking_orders','freight_knowledge_entries')
 and 'authenticated'=any(p.roles) and position(a.user_id::text in coalesce(p.qual,''))>0
)=7
on conflict do nothing;

create table if not exists audit_private.data_change_log (
 id bigint generated always as identity primary key,
 occurred_at timestamptz not null default clock_timestamp(),
 batch_id bigint not null default txid_current(),
 actor_id uuid,
 actor_kind text not null check(actor_kind in ('user','system')),
 module text not null,
 table_name text not null,
 record_key text not null,
 parent_key text,
 record_label text,
 operation text not null check(operation in ('INSERT','UPDATE','DELETE')),
 changed_fields text[] not null,
 before_values jsonb not null default '{}'::jsonb,
 after_values jsonb not null default '{}'::jsonb
);
alter table audit_private.viewers enable row level security;
alter table audit_private.data_change_log enable row level security;
revoke all on all tables in schema audit_private from public,anon,authenticated;
revoke all on all sequences in schema audit_private from public,anon,authenticated;
create index if not exists audit_log_date_id on audit_private.data_change_log(occurred_at desc,id desc);
create index if not exists audit_log_module_id on audit_private.data_change_log(module,id desc);
create index if not exists audit_log_record_id on audit_private.data_change_log(table_name,record_key,id desc);
create index if not exists audit_log_actor_id on audit_private.data_change_log(actor_id,id desc);
create index if not exists audit_log_batch_id on audit_private.data_change_log(batch_id,id desc);

-- Retain only selected bounded scalar values. Pricing JSON records a small
-- reviewed set of numerical/rate/date fields; nested notes and raw data are absent.
create or replace function audit_private.logged_value(field text,val jsonb,safe_fields text[])
returns jsonb language sql immutable set search_path=''
as $fn$
 select case
 when val is null or val='null'::jsonb then 'null'::jsonb
 when field=any(safe_fields) and jsonb_typeof(val) in ('number','boolean') then val
 when field=any(safe_fields) and field not in ('quote','selling_values','operation_fees','operation_percentages','source_quote') and jsonb_typeof(val)='string' then to_jsonb(left(val#>>'{}',180))
 when field=any(safe_fields) and field in ('quote','selling_values','operation_fees','operation_percentages','source_quote')
      and jsonb_typeof(val)='object' then
  coalesce((select jsonb_object_agg(k.value_key,k.value_data)
   from jsonb_each(val) k(value_key,value_data)
   where ((field in ('selling_values','operation_fees','operation_percentages') and k.value_key ~ '^[A-Za-z0-9_:-]{1,50}$'
     and jsonb_typeof(k.value_data) in ('number','boolean'))
    or (k.value_key=any(array['price','currency','validFrom','validUntil','container','equipment','unit','cbm','ton','fixed','minimum','ratio','freeDays','overdueDaily','lossAmount','lossAfterDays','lossCurrency','referenceOnly','manualPricingOnly'])
     and (jsonb_typeof(k.value_data) in ('number','boolean') or (jsonb_typeof(k.value_data)='string'
       and (k.value_data#>>'{}') ~ '^[A-Za-z0-9.,+%:/ -]{1,36}$'
       and (k.value_data#>>'{}') !~ '[[:alpha:]]{7,}')) and length(k.value_data::text)<=64))
  ),'{}'::jsonb)||jsonb_build_object('_other_fields','其他明细不记录')
 else to_jsonb('内容不记录'::text) end
$fn$;
revoke all on function audit_private.logged_value(text,jsonb,text[]) from public,anon,authenticated;

create or replace function audit_private.capture_business_change()
returns trigger language plpgsql security definer set search_path=''
as $fn$
declare
 old_row jsonb := '{}'::jsonb;
 new_row jsonb := '{}'::jsonb;
 row_ref jsonb;
 changes text[];
 before_log jsonb;
 after_log jsonb;
 rec_key text;
 parent_ref text;
 label_ref text;
 actor uuid := auth.uid();
 safe_fields text[] := string_to_array(TG_ARGV[4],',');
begin
 if TG_OP<>'INSERT' then old_row:=to_jsonb(OLD); end if;
 if TG_OP<>'DELETE' then new_row:=to_jsonb(NEW); end if;
 row_ref:=case when TG_OP='DELETE' then old_row else new_row end;
 select coalesce(array_agg(k order by k),'{}'::text[]) into changes
 from jsonb_object_keys(old_row||new_row) k
 where k not in ('created_at','updated_at','revision','mail_dns_checked_at','checked_at','last_checked_at','last_crawled_at','last_crawl_error','last_crawl_status','auto_snapshot','pending_updates','cursor')
  and (coalesce(old_row->k,'null'::jsonb) is distinct from coalesce(new_row->k,'null'::jsonb));
 if cardinality(changes)=0 then return null; end if;
 select string_agg(coalesce(row_ref->>part,'?'),':' order by ord) into rec_key
 from unnest(string_to_array(TG_ARGV[1],',')) with ordinality key_parts(part,ord);
 if TG_ARGV[2]<>'' then label_ref:=left(row_ref->>TG_ARGV[2],140); end if;
 if TG_ARGV[3]<>'' then parent_ref:=left(row_ref->>TG_ARGV[3],180); end if;
 -- Resolve a company label through its indexed key, not raw contact names.
 if label_ref is null and parent_ref is not null then
  if TG_TABLE_NAME in ('freight_contacts','freight_followups','freight_shipments','freight_mail_messages','freight_portal_crm_links') then
   select left(company_name,140) into label_ref from public.freight_companies where id=parent_ref;
  elsif TG_TABLE_NAME in ('supplier_contacts','supplier_routes','supplier_documents','supplier_incidents','supplier_reviews') then
   select left(company_name,140) into label_ref from public.suppliers where id=parent_ref::uuid;
  end if;
 end if;
 select coalesce(jsonb_object_agg(k,audit_private.logged_value(k,old_row->k,safe_fields)),'{}'::jsonb),
  coalesce(jsonb_object_agg(k,audit_private.logged_value(k,new_row->k,safe_fields)),'{}'::jsonb)
 into before_log,after_log from unnest(changes) k;
 insert into audit_private.data_change_log(actor_id,actor_kind,module,table_name,record_key,parent_key,record_label,operation,changed_fields,before_values,after_values)
 values(actor,case when actor is null then 'system' else 'user' end,TG_ARGV[0],TG_TABLE_NAME,left(coalesce(rec_key,'?'),200),parent_ref,label_ref,TG_OP,changes,before_log,after_log);
 return null;
end;
$fn$;
revoke all on function audit_private.capture_business_change() from public,anon,authenticated;

-- Explicit table and field allowlist: never copy credentials, bank information,
-- raw customer contact details, message bodies or documents into audit storage.
-- Operational job queue heartbeats and immutable source snapshots are excluded.
do $triggers$
declare cfg record;
begin
 for cfg in select * from (values
 ('freight_companies','客户资源','id','company_name','','company_name,status,role,region,industry,owner,development_stage,is_key_customer,current_routes,shipment_count,first_shipment,last_shipment'),
 ('freight_contacts','客户资源','id','','company_id','company_id,channel,status,email_allowed,mail_dns_result,mail_send_reviewed_at'),
 ('freight_followups','客户资源','id','','company_id','company_id,next_date,owner_id'),
 ('enterprise_group_members','企业关联','id','group_name','customer_id','group_name,group_key,customer_id,supplier_id,member_role'),
 ('suppliers','供应商','id','company_name','','company_name,supplier_type,country,city,region,status,risk_level,rating,currency,main_routes'),
 ('supplier_contacts','供应商','id','','supplier_id','supplier_id,title,is_primary'),
 ('supplier_routes','供应商','id','','supplier_id','supplier_id,origin,destination,transport_mode,service_type,transit_days_min,transit_days_max,price,currency,effective_from,effective_to'),
 ('supplier_documents','供应商','id','','supplier_id','supplier_id,document_type,issue_date,expiry_date,verified'),
 ('supplier_incidents','供应商','id','','supplier_id','supplier_id,incident_type,incident_date,severity,financial_loss,currency,status'),
 ('supplier_reviews','供应商','id','','supplier_id','supplier_id,review_date,price_score,service_score,timeliness_score,compliance_score,overall_score,incident_count'),
 ('freight_fcl_rail_rates','采购成本','id','origin','supplier_id','origin,destination,supplier_id,status,supersedes_id,quote'),
 ('freight_container_rental_rates','采购成本','id','origin','supplier_id','origin,destination,supplier_id,status,supersedes_id,quote'),
 ('freight_domestic_rates','采购成本','id','origin','supplier_id','kind,origin,destination,supplier_id,status,supersedes_id,quote'),
 ('freight_trucking_rates','采购成本','id','origin','supplier_id','origin,destination,supplier_id,status,supersedes_id,quote'),
 ('freight_overseas_delivery_rates','采购成本','id','origin','supplier_id','origin,destination,supplier_id,status,supersedes_id,quote'),
 ('freight_rail_plans','采购成本','id','origin','','origin,destination,status,valid_from,valid_until,supersedes_id'),
 ('freight_purchase_selling_prices','销售报价','source_kind,source_id','','source_id','source_kind,source_id,currency,selling_values,operation_fees,operation_percentages,public_enabled,public_checked_at'),
 ('freight_sales_price_candidates','销售报价','source_kind,source_id','origin','source_id','source_kind,source_id,origin,destination,source_status,source_quote,purchase_amount,purchase_currency,valid_from,valid_until,review_status,selling_price_override,markup_percent,purchase_price_override,override_valid_until,reviewed_at'),
 ('freight_public_quotes','销售报价','id','origin','','origin,station,destination,transport,service_scope,container,currency,unit,unit_price_low,unit_price_high,minimum_charge,ratio,valid_from,valid_until,status,equipment,shipment_fee,display_kind,approved_at'),
 ('freight_monthly_price_followups','采购成本','month_start,item_key','','','month_start,item_key,follow_date,paused'),
 ('freight_cost_snapshots','采购成本','id','route','','route'),
 ('freight_booking_orders','订单运输','id','reference','','reference,customer_name,destination,status,company_id,version'),
 ('freight_shipments','订单运输','id','','company_id','company_id,train_date,origin,destination,container_type,container_quantity'),
 ('freight_tracking_imports','运踪','id','operator','','operator,as_of,train_count,incident_count,status'),
 ('freight_mail_messages','邮件','id','','company_id','company_id,contact_id,supplier_id,purpose,status,reply_status,delivery_status,sent_at,scheduled_at,draft_batch_id'),
 ('freight_mail_templates','邮件','id','name','','name,purpose'),
 ('freight_mail_rules','邮件','id','','','batch_limit,daily_limit,send_mode,default_scheduled_at'),
 ('freight_knowledge_entries','知识库','id','title','','kind,status,version,valid_until,effective_from,shipment_type,route_id,supplier_id,station_id'),
 ('freight_knowledge_topics','知识库','id','name','','code,name,sort_order,active'),
 ('freight_knowledge_topic_entries','知识库','topic_id,entry_id','','topic_id','topic_id,entry_id,relation_type,priority'),
 ('freight_master_data','基础资料','id','name_zh','','kind,code,name_zh,name_en,category,country,city,unit,enabled'),
 ('freight_countries','基础资料','iso2','name_zh','','iso2,name_zh,name_en,currency,region,subregion,business_region,enabled'),
 ('domestic_warehouses','基础资料','id','name','','name,warehouse_type,port,supplier,country,enabled'),
 ('freight_exhibitions','获客资源','id','name','','name,edition,country,city,industry,starts_on,ends_on,status,directory_status,auto_update,category,exhibition_type,tier'),
 ('freight_exhibitors','获客资源','id','company_name','exhibition_id','exhibition_id,company_name,country,city,industry,company_type,status,crm_company_id'),
 ('freight_directory_entries','获客资源','id','company_name','company_id','directory_code,company_id,company_name,country,industry,contact_state'),
 ('freight_industry_directories','获客资源','code','name','','code,name,industry,region,resource_type,priority,enabled,collection_mode,access_status'),
 ('freight_portal_crm_links','企业关联','crm_company_id,portal_company_id','','crm_company_id','crm_company_id,portal_company_id'),
 ('freight_map_supplier_sources','供应商','station_id,name','name','station_id','station_id,name,service,checked_on,evidence_verified,evidence_scope')
 ) v(tbl,mod,key_fields,label_field,parent_field,safe_fields)
 loop
  -- Hardcoded, reviewed identifiers; no runtime/user-supplied dynamic SQL.
  execute format('drop trigger if exists crm_business_audit on public.%I',cfg.tbl);
  execute format('create trigger crm_business_audit after insert or update or delete on public.%I for each row execute function audit_private.capture_business_change(%L,%L,%L,%L,%L)',
    cfg.tbl,cfg.mod,cfg.key_fields,cfg.label_field,cfg.parent_field,cfg.safe_fields);
 end loop;
end
$triggers$;

-- Only designated existing internal staff may read audit history. Page is keyset
-- paginated and date-bounded; no client writes/deletes, no historical backfill.
create or replace function public.freight_data_audit_page(
 p_from timestamptz default null,p_to timestamptz default null,p_module text default null,
 p_operation text default null,p_actor text default null,p_query text default null,
 p_before_id bigint default null,p_limit integer default 50
) returns jsonb language plpgsql stable security definer
set search_path='' set jit='off' as $fn$
declare
 uid uuid:=auth.uid();
 from_at timestamptz:=coalesce(p_from,now()-interval '7 days');
 to_at timestamptz:=coalesce(p_to,now()+interval '1 minute');
 lim integer:=least(100,greatest(1,coalesce(p_limit,50)));
 q text:=lower(btrim(coalesce(p_query,'')));
 act uuid;
 result jsonb;
begin
 if uid is null or not exists(select 1 from audit_private.viewers v where v.user_id=uid)
   or not exists(select 1 from public.freight_mail_access m where m.user_id=uid)
   or (select count(distinct p.tablename) from pg_catalog.pg_policies p
       where p.schemaname='public' and p.tablename in ('freight_companies','suppliers','freight_fcl_rail_rates','freight_public_quotes','freight_purchase_selling_prices','freight_booking_orders','freight_knowledge_entries')
        and 'authenticated'=any(p.roles) and position(uid::text in coalesce(p.qual,''))>0)<>7 then
  raise exception '无数据变更日志查看权限' using errcode='42501';
 end if;
 if to_at<=from_at or to_at-from_at>interval '366 days' or length(q)>150 then
  raise exception '请选择有效时间范围（最多366天）和查询词' using errcode='22023';
 end if;
 if coalesce(p_operation,'') not in ('','INSERT','UPDATE','DELETE') then raise exception '无效操作类型'; end if;
 if coalesce(p_actor,'') not in ('','system') then
  if p_actor !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then raise exception '无效操作人'; end if;
  act:=p_actor::uuid;
 end if;
 with matched as materialized (
  select l.* from audit_private.data_change_log l
  where l.occurred_at>=from_at and l.occurred_at<to_at
   and (p_before_id is null or l.id<p_before_id)
   and (coalesce(p_module,'')='' or l.module=p_module)
   and (coalesce(p_operation,'')='' or l.operation=p_operation)
   and (coalesce(p_actor,'')='' or (p_actor='system' and l.actor_id is null) or l.actor_id=act)
   and (q='' or strpos(lower(concat_ws(' ',l.record_key,l.parent_key,l.record_label,l.table_name,l.batch_id::text,array_to_string(l.changed_fields,' '))),q)>0)
  order by l.id desc limit lim+1
 ), page_rows as (
  select l.id,(to_jsonb(l)||jsonb_build_object('id',l.id::text,'batch_id',l.batch_id::text,
    'actor_label',case when l.actor_id is null then '后台 / 系统' else coalesce(nullif(split_part(u.email,'@',1),''),left(l.actor_id::text,8)) end)) row
  from (select * from matched order by id desc limit lim) l left join auth.users u on u.id=l.actor_id
 )
 select jsonb_build_object(
  'rows',coalesce((select jsonb_agg(row order by id desc) from page_rows),'[]'::jsonb),
  'has_more',(select count(*)>lim from matched),
  'next_before_id',(select min(id)::text from page_rows),
  'actors',coalesce((select jsonb_agg(jsonb_build_object('id',v.user_id::text,'label',coalesce(nullif(split_part(u.email,'@',1),''),left(v.user_id::text,8)))) from audit_private.viewers v left join auth.users u on u.id=v.user_id),'[]'::jsonb)
 ) into result;
 return result;
end;
$fn$;
revoke all on function public.freight_data_audit_page(timestamptz,timestamptz,text,text,text,text,bigint,integer) from public,anon;
grant execute on function public.freight_data_audit_page(timestamptz,timestamptz,text,text,text,text,bigint,integer) to authenticated;
