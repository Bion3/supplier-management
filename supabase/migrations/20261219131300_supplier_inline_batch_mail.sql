-- Supplier-only bulk preflight. The customer RPC and shared SMTP worker are unchanged.
create function public.freight_supplier_mail_scope(p_ids uuid[])
returns table(id uuid,company_name text,contact_name text,country text,email text,status text,reason text)
language plpgsql stable security invoker set search_path='' as $$
begin
 if auth.uid() is null or not exists(select 1 from public.freight_mail_access a where a.user_id=auth.uid()) then
  raise exception '账号未获邮件系统权限。';
 end if;
 if coalesce(cardinality(p_ids),0) not between 1 and 30 or array_position(p_ids,null) is not null then
  raise exception '每批仅接受 1 至 30 家供应商。';
 end if;
 return query select s.id,s.company_name::text,s.contact_name::text,s.country::text,s.email::text,s.status::text,
  public.freight_supplier_mail_reason(s.id,s.email)
 from public.suppliers s where s.id=any(p_ids);
end
$$;

create function public.freight_supplier_mail_prepare_batch(p_ids uuid[],p_scheduled_at timestamptz)
returns table(id uuid,status text,scheduled_at timestamptz,error text)
language plpgsql security invoker set search_path='' as $$
begin
 if auth.uid() is null or not exists(select 1 from public.freight_mail_access a where a.user_id=auth.uid()) then
  raise exception '账号未获邮件系统权限。';
 end if;
 if coalesce(cardinality(p_ids),0) not between 1 and 30 or array_position(p_ids,null) is not null then
  raise exception '每批仅接受 1 至 30 封供应商邮件。';
 end if;
 if p_scheduled_at is null or p_scheduled_at<=clock_timestamp()+interval '30 seconds' then
  raise exception '请选择未来的发送时间。';
 end if;
 -- Serialize submitters with other supplier submissions and the existing worker.
 perform pg_advisory_xact_lock(72744001);
 return query
 with inputs as (
  select i.value as mail_id,min(i.ordinality) as position
  from unnest(p_ids) with ordinality i(value,ordinality) group by i.value
 ), eligible as (
  select distinct on (lower(btrim(m.recipient))) m.id as mail_id
  from inputs i join public.freight_mail_messages m on m.id=i.mail_id
  where m.status='draft' and m.owner_id=auth.uid() and m.supplier_id is not null
    and m.company_id is null and m.contact_id is null
    and m.purpose in ('供应商询价','供应商订舱与操作','供应商对账','供应商合作')
    and length(m.recipient)<=254
    and m.recipient ~ '^[A-Za-z0-9.!#$%&''*+/=?^_`{|}~-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$'
    and m.subject !~ E'[\r\n]' and m.subject !~ '\{\{[^}]+\}\}' and m.body !~ '\{\{[^}]+\}\}'
    and m.subject !~* '【填写：[^】]+】|\[Fill in:[^\]]+\]'
    and m.body !~* '【填写：[^】]+】|\[Fill in:[^\]]+\]'
    and public.freight_supplier_mail_reason(m.supplier_id,m.recipient)=''
  order by lower(btrim(m.recipient)),i.position
 ), updated as (
  update public.freight_mail_messages m set status='scheduled',scheduled_at=p_scheduled_at,error=null
   from eligible e where m.id=e.mail_id and m.status='draft'
   returning m.id as mail_id
 )
 select i.mail_id,case when u.mail_id is not null then 'scheduled' else 'draft' end,
  case when u.mail_id is not null then p_scheduled_at else null::timestamptz end,
  case when u.mail_id is null then '未入队：请核对邮箱、草稿状态或同批重复地址。' else null::text end
 from inputs i left join updated u on u.mail_id=i.mail_id order by i.position;
end
$$;
revoke all on function public.freight_supplier_mail_scope(uuid[]) from public,anon;
revoke all on function public.freight_supplier_mail_prepare_batch(uuid[],timestamptz) from public,anon;
grant execute on function public.freight_supplier_mail_scope(uuid[]) to authenticated;
grant execute on function public.freight_supplier_mail_prepare_batch(uuid[],timestamptz) to authenticated;
