-- Match CRM business evidence, not the company's address or country.
-- Keep the existing list, count, pagination, location and selection logic.
create or replace function public.freight_crm_business_page(
 p_filters jsonb default '{}'::jsonb,
 p_offset integer default 0,
 p_limit integer default 30,
 p_mode text default 'page',
 p_ids text[] default null
) returns jsonb
language plpgsql stable security invoker set search_path = ''
as $fn$
declare
 market text := p_filters->>'business_region';
 pattern text;
 poland constant text := '(波兰|波蘭|华沙|華沙|马拉舍维奇|馬拉舍維奇|罗兹|羅茲|格但斯克|波兹南|\m(Poland|Polska|Warsaw|Warszawa|Małaszewicze|Malaszewicze|Lodz|Łódź|Poznań|Gdańsk)\M)';
 germany constant text := '(德国|德國|汉堡|漢堡|杜伊斯堡|慕尼黑|法兰克福|柏林|\m(Germany|Deutschland|Hamburg|Duisburg|Munich|München|Frankfurt|Berlin)\M)';
begin
 if p_mode not in ('page','ids') or p_mode is null then
   raise exception 'Unsupported CRM business-region request' using errcode='22023';
 end if;
 pattern := case market
  when 'IR' then '(伊朗|德黑兰|德黑蘭|马什哈德|马什赫德|阿巴斯港|因切布伦|因切布隆|\m(Iran|Tehran|Mashhad|Bandar[ -]?Abbas|Incheh[ -]?Borun)\M|ایران|تهران)'
  when 'CA' then '(中亚|中亞|哈萨克斯坦|哈薩克斯坦|乌兹别克斯坦|烏茲別克斯坦|吉尔吉斯斯坦|塔吉克斯坦|土库曼斯坦|阿拉木图|塔什干|阿斯塔纳|杜尚别|阿克套|比什凯克|\m(Central Asia|Kazakhstan|Uzbekistan|Kyrgyzstan|Tajikistan|Turkmenistan|Almaty|Tashkent|Astana|Aktau|Dushanbe|Bishkek)\M)'
  when 'RU' then '(俄罗斯|俄羅斯|莫斯科|叶卡捷琳堡|圣彼得堡|沃尔西诺|\m(Russia|Moscow|Yekaterinburg|Ekaterinburg|Vorsino|St[. ]*Petersburg)\M|Россия|Москва)'
  when 'PL' then poland
  when 'DE' then germany
  when 'EU' then poland||'|'||germany||'|(欧洲|歐洲|欧盟|歐盟|匈牙利|捷克|意大利|法国|法国巴黎|西班牙|荷兰|比利时|英国|希腊|奥地利|葡萄牙|罗马尼亚|瑞典|芬兰|挪威|丹麦|斯洛伐克|斯洛文尼亚|立陶宛|拉脱维亚|爱沙尼亚|克罗地亚|保加利亚|瑞士|爱尔兰|卢森堡|布达佩斯|布拉格|米兰|巴黎|鹿特丹|安特卫普|伦敦|\m(Europe|Hungary|Czechia|Czech Republic|Italy|France|Spain|Netherlands|Belgium|UK|United Kingdom|Greece|Austria|Portugal|Romania|Sweden|Finland|Norway|Denmark|Slovakia|Slovenia|Lithuania|Latvia|Estonia|Croatia|Bulgaria|Switzerland|Ireland|Luxembourg|Budapest|Prague|Milan|Paris|Rotterdam|Antwerp|London)\M)'
 end;
 if pattern is null then
   raise exception 'Unknown business region' using errcode='22023';
 end if;

 with eligible as (
  select c.id from public.freight_companies c
   where (p_ids is null or c.id=any(p_ids)) and (
     coalesce(c.current_routes,'') ~* pattern or coalesce(c.historical_routes::text,'') ~* pattern
     or (market='IR' and c.notes like '【大客户线索】用户提供货物单据，%' and c.notes like '%中国至伊朗的询价线索%'))
  union
  select s.company_id from public.freight_shipments s
   where (p_ids is null or s.company_id=any(p_ids))
     and (s.origin ~* pattern or s.destination ~* pattern)
  union
  select b.company_id::text from public.freight_booking_orders b
   where b.company_id is not null and (p_ids is null or b.company_id::text=any(p_ids))
     and coalesce(b.status,'') !~* '(draft|cancel|草稿|取消|作废)'
     and b.destination ~* pattern
 )
 select coalesce(array_agg(id),'{}'::text[]) into p_ids from eligible;
 return public.freight_crm_page(p_filters-'business_region',p_offset,p_limit,p_mode,p_ids);
end;
$fn$;

revoke all on function public.freight_crm_business_page(jsonb,integer,integer,text,text[]) from public,anon;
grant execute on function public.freight_crm_business_page(jsonb,integer,integer,text,text[]) to authenticated,service_role;
