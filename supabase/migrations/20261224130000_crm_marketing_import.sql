-- Resolve only the companies explicitly selected in CRM. Never change existing weekly entries.
create function public.freight_crm_marketing_import(p_ids text[],p_preview jsonb default null,p_evidence text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 actor uuid:=auth.uid();
 monday date:=date_trunc('week',now() at time zone 'Asia/Shanghai')::date;
 result jsonb;
 added integer;
begin
 if not exists(select from public.freight_mail_access where user_id=actor) then raise exception '无邮件权限'; end if;
 if coalesce(cardinality(p_ids),0) not between 1 and 100 then raise exception '每次请选择 1–100 家客户'; end if;
 if p_preview is not null then perform pg_advisory_xact_lock(72744002); end if;
 with selected as (
  select distinct unnest(p_ids) company_id
 ), companies as (
  select s.company_id,c.company_name,c.region,case
   when c.region in ('德国','波兰','荷兰','法国','意大利','比利时','西班牙','英国','捷克','奥地利','瑞士','瑞典','丹麦') then '欧洲'
   when c.region in ('哈萨克斯坦','乌兹别克斯坦','吉尔吉斯斯坦','塔吉克斯坦','土库曼斯坦') then '中亚'
  end lane from selected s left join public.freight_companies c on c.id=s.company_id
 ), checked as materialized (
  select c.*,t.id contact_id,lower(trim(t.value)) recipient,t.mail_send_reviewed_at reviewed,
   case when c.lane is null then '线路暂不支持或需合规审核'
    when t.id is null then '没有邮箱'
    when exists(select from mail_private.marketing_members x where x.week_of=monday
      and (x.company_id=c.company_id or x.contact_id=t.id or x.recipient=lower(trim(t.value)))) then '本周清单已有该客户或邮箱'
    when coalesce(trim(t.value),'') !~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$' then '邮箱格式无效'
    else mail_private.marketing_check(row(t.id,c.company_id,lower(trim(t.value)),c.lane,'',actor,now(),monday,null)::mail_private.marketing_members)
   end reason
  from companies c left join public.freight_contacts t on t.company_id=c.company_id and t.channel='邮箱'
 ), preferred as (
  select distinct on(company_id) * from checked
   order by company_id,reason nulls first,reviewed desc nulls last,contact_id
 ), ranked as (
  select *,row_number() over(partition by recipient order by reason nulls first,company_id) as pos from preferred
 )
 select jsonb_build_object('week',monday,'rows',jsonb_agg(jsonb_build_object(
  'company_id',company_id,'company',company_name,'region',region,'lane',lane,'id',contact_id,
  'email',recipient,'reason',coalesce(reason,case when pos>1 then '同批邮箱重复' end))
  order by company_id)) into result from ranked;
 if p_preview is null then return result; end if;
 if result is distinct from p_preview then raise exception '客户或清单状态已变更，请重新预览'; end if;
 if coalesce(length(trim(p_evidence)),0) not between 4 and 300 then raise exception '请填写营销许可来源、日期与范围'; end if;
 insert into mail_private.marketing_members(contact_id,company_id,recipient,lane,evidence,recorded_by,recorded_at,week_of,enabled_by)
 select j->>'id',j->>'company_id',j->>'email',j->>'lane',trim(p_evidence),actor,now(),monday,null
 from jsonb_array_elements(result->'rows') j where j->>'reason' is null
 on conflict(contact_id) do update set company_id=excluded.company_id,recipient=excluded.recipient,
 lane=excluded.lane,evidence=excluded.evidence,recorded_by=actor,recorded_at=now(),week_of=monday,enabled_by=null
 where marketing_members.week_of is distinct from monday;
 get diagnostics added=row_count;
 insert into mail_private.marketing_log values(now(),actor,'crm_import',jsonb_build_object('companies',p_ids,'added',added));
 return jsonb_build_object('added',added);
end $$;
revoke execute on function public.freight_crm_marketing_import(text[],jsonb,text) from public,anon;
grant execute on function public.freight_crm_marketing_import(text[],jsonb,text) to authenticated;
