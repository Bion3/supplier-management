-- One group membership per CRM record. Existing customer/supplier data stays independent.
create table public.enterprise_group_members (
 id uuid primary key default gen_random_uuid(),
 group_name text not null check (group_name = btrim(group_name) and char_length(group_name) between 1 and 120),
 group_key text generated always as (lower(group_name)) stored,
 customer_id text unique references public.freight_companies(id) on delete cascade,
 supplier_id uuid unique references public.suppliers(id) on delete cascade,
 member_role text not null check (member_role in ('母公司','子公司','分公司','同集团成员')),
 evidence text not null default '' check (char_length(evidence)<=500),
 check (num_nonnulls(customer_id,supplier_id)=1)
);
create index enterprise_group_members_name_idx on public.enterprise_group_members(group_key);
alter table public.enterprise_group_members enable row level security;
revoke all on public.enterprise_group_members from public, anon, authenticated;
grant select, insert, update(member_role,evidence), delete on public.enterprise_group_members to authenticated;
create policy enterprise_group_member_access on public.enterprise_group_members for all to authenticated
using (
 (customer_id is not null and exists (select 1 from public.freight_companies c where c.id=customer_id))
 or (supplier_id is not null and exists (select 1 from public.suppliers s where s.id=supplier_id))
)
with check (
 (customer_id is not null and exists (select 1 from public.freight_companies c where c.id=customer_id))
 or (supplier_id is not null and exists (select 1 from public.suppliers s where s.id=supplier_id))
);

create function public.enterprise_group_details(p_kind text,p_record text)
returns jsonb language sql stable security invoker set search_path='' as $$
 select coalesce(jsonb_agg(to_jsonb(m) - 'group_key' || jsonb_build_object(
 'kind',case when c.id is not null then 'customer' else 'supplier' end,
 'record_id',coalesce(c.id,s.id::text),'name',coalesce(c.company_name,s.company_name),
 'place',coalesce(c.region,concat_ws(' / ',nullif(s.country,''),nullif(s.city,'')))
 ) order by case m.member_role when '母公司' then 0 when '子公司' then 1 when '分公司' then 2 else 3 end,
 coalesce(c.company_name,s.company_name), m.id),'[]'::jsonb)
 from public.enterprise_group_members m
 left join public.freight_companies c on c.id=m.customer_id
 left join public.suppliers s on s.id=m.supplier_id
 where m.group_key=(select g.group_key from public.enterprise_group_members g where
   (p_kind='customer' and g.customer_id=p_record) or
   (p_kind='supplier' and g.supplier_id=(case when p_record ~* '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$' then p_record::uuid end)))
 and (c.id is not null or s.id is not null);
$$;
create function public.enterprise_group_find(p_name text)
returns table(kind text,record_id text,name text,place text,group_name text)
language sql stable security invoker set search_path='' as $$
 with q as (select replace(replace(replace(btrim(p_name),'!','!!'),'%','!%'),'_','!_') as term where char_length(btrim(p_name)) between 2 and 120),
 matches as (
 (select 'customer'::text as kind,c.id as record_id,c.company_name as name,c.region as place,g.group_name
 from q cross join public.freight_companies c left join public.enterprise_group_members g on g.customer_id=c.id
 where c.company_name ilike '%'||q.term||'%' escape '!' order by c.company_name,c.id limit 12)
 union all
 (select 'supplier'::text,s.id::text,s.company_name,concat_ws(' / ',nullif(s.country,''),nullif(s.city,'')),g.group_name
 from q cross join public.suppliers s left join public.enterprise_group_members g on g.supplier_id=s.id
 where s.company_name ilike '%'||q.term||'%' escape '!' or s.company_name_en ilike '%'||q.term||'%' escape '!'
 order by s.company_name,s.id limit 12)
 ) select * from matches order by kind,name,record_id;
$$;
revoke all on function public.enterprise_group_details(text,text), public.enterprise_group_find(text) from public,anon,authenticated;
grant execute on function public.enterprise_group_details(text,text), public.enterprise_group_find(text) to authenticated;

create function public.enterprise_group_add(p_kind text,p_record text,p_group text,p_role text,p_evidence text,p_create boolean)
returns void language plpgsql security invoker set search_path='' as $$
declare
 label text := btrim(p_group);
 existing_label text;
begin
 if p_kind not in ('customer','supplier') or p_record is null or length(p_record)=0
    or label is null or char_length(label) not between 1 and 120 or p_create is null then
  raise exception '无效的企业或集团' using errcode='22023';
 end if;
 perform pg_advisory_xact_lock(hashtextextended('enterprise-group:'||lower(label),0));
 select g.group_name into existing_label from public.enterprise_group_members g
 where g.group_key=lower(label) order by g.id limit 1;
 if p_create and existing_label is not null then
   raise exception '同名集团已存在，请搜索该集团的成员后加入。' using errcode='P0001';
 elsif not p_create and existing_label is null then
   raise exception '集团已不存在，请刷新后重试。' using errcode='P0001';
 end if;
 insert into public.enterprise_group_members(group_name,customer_id,supplier_id,member_role,evidence)
 values(coalesce(existing_label,label),case when p_kind='customer' then p_record end,
 case when p_kind='supplier' then p_record::uuid end,p_role,coalesce(p_evidence,''));
end;
$$;
revoke all on function public.enterprise_group_add(text,text,text,text,text,boolean) from public,anon,authenticated;
grant execute on function public.enterprise_group_add(text,text,text,text,text,boolean) to authenticated;
