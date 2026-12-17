-- Bilingual CRM search only; existing region values, RLS and filters are unchanged.
create or replace function public.freight_crm_region_terms(raw text)
returns text[] language sql immutable set search_path = '' as $$
 with q as (select regexp_replace(lower(btrim(coalesce(raw,''))),'[[:space:]]*/[[:space:]]*',' / ','g') needle)
 select coalesce((select terms from (values
  (array['汉堡','hamburg','汉堡市','漢堡','汉堡 / hamburg']::text[]),
  (array['德国','germany','deutschland','德國','德国 / germany']::text[]),
  (array['波兰','poland','polska','波蘭','波兰 / poland']::text[]),
  (array['华沙','warsaw','warszawa','華沙','华沙 / warsaw']::text[]),
  (array['杜伊斯堡','duisburg','杜堡','杜伊斯堡 / duisburg']::text[]),
  (array['马拉舍维奇','małaszewicze','malaszewicze','马拉舍维切','馬拉舍維奇','马拉舍维奇 / małaszewicze']::text[]),
  (array['格但斯克','gdańsk','gdansk','格但斯克市','格但斯克 / gdańsk']::text[]),
  (array['罗兹','łódź','lodz','罗兹市','羅茲','罗兹 / łódź']::text[]),
  (array['柏林','berlin','柏林市','柏林 / berlin']::text[]),
  (array['法兰克福','frankfurt','法蘭克福','法兰克福 / frankfurt']::text[]),
  (array['鹿特丹','rotterdam','鹿特丹 / rotterdam']::text[]),
  (array['安特卫普','antwerp','antwerpen','安特衛普','安特卫普 / antwerp']::text[]),
  (array['荷兰','netherlands','nederland','荷蘭','荷兰 / netherlands']::text[]),
  (array['比利时','belgium','belgië','belgique','比利時','比利时 / belgium']::text[]),
  (array['捷克','czechia','czech republic','česko','捷克 / czechia']::text[]),
  (array['布拉格','prague','praha','布拉格 / prague']::text[]),
  (array['匈牙利','hungary','magyarország','匈牙利 / hungary']::text[]),
  (array['布达佩斯','budapest','布達佩斯','布达佩斯 / budapest']::text[]),
  (array['意大利','italy','italia','義大利','意大利 / italy']::text[]),
  (array['米兰','milan','milano','米蘭','米兰 / milan']::text[]),
  (array['法国','france','法國','法国 / france']::text[]),
  (array['巴黎','paris','巴黎 / paris']::text[]),
  (array['英国','united kingdom','great britain','英國','英国 / united kingdom']::text[]),
  (array['伦敦','london','倫敦','伦敦 / london']::text[]),
  (array['俄罗斯','russia','russian federation','俄羅斯','俄罗斯 / russia']::text[]),
  (array['莫斯科','moscow','moskva','москва','莫斯科 / moscow']::text[]),
  (array['哈萨克斯坦','kazakhstan','哈薩克斯坦','哈萨克斯坦 / kazakhstan']::text[]),
  (array['阿拉木图','almaty','阿拉木圖','阿拉木图 / almaty']::text[]),
  (array['伊朗','iran','伊朗 / iran']::text[]),
  (array['德黑兰','tehran','德黑蘭','德黑兰 / tehran']::text[]),
  (array['中国','china','中国大陆','中國','中国 / china']::text[]),
  (array['上海','shanghai','上海市','上海 / shanghai']::text[]),
  (array['宁波','ningbo','宁波市','寧波','宁波 / ningbo']::text[]),
  (array['浙江','zhejiang','浙江省','浙江 / zhejiang']::text[]),
  (array['广东','guangdong','广东省','廣東','广东 / guangdong']::text[]),
  (array['深圳','shenzhen','深圳市','深圳 / shenzhen']::text[]),
  (array['武汉','wuhan','武汉市','武漢','武汉 / wuhan']::text[]),
  (array['西安','xi’an','xi''an','xian','西安市','西安 / xi’an']::text[]),
  (array['郑州','zhengzhou','郑州市','鄭州','郑州 / zhengzhou']::text[]),
  (array['重庆','chongqing','重庆市','重慶','重庆 / chongqing']::text[]),
  (array['成都','chengdu','成都市','成都 / chengdu']::text[]),
  (array['义乌','yiwu','义乌市','義烏','义乌 / yiwu']::text[])
 ) a(terms) where q.needle=any(terms) limit 1),array[q.needle])
 from q
$$;

create or replace function public.freight_crm_region_matches(stored text, terms text[])
returns boolean language sql immutable set search_path = '' as $$
 select case
  when cardinality(terms)=1 then position(terms[1] in lower(coalesce(stored,'')))>0
  else exists (select 1 from unnest(terms[1:cardinality(terms)-1]) v(term)
               where case when term ~ '[一-龥]' then position(term in lower(coalesce(stored,'')))>0
                     else lower(coalesce(stored,'')) ~ ('(^|[^[:alnum:]_])'||term||'([^[:alnum:]_]|$)') end)
 end
$$;

revoke all on function public.freight_crm_region_terms(text),public.freight_crm_region_matches(text,text[]) from public,anon;
grant execute on function public.freight_crm_region_terms(text),public.freight_crm_region_matches(text,text[]) to authenticated,service_role;

-- Guard against replacing a definition changed after this patch was verified.
do $region_patch$
declare body text;
begin
 body:=pg_get_functiondef('public.freight_crm_page_before_enrichment(jsonb,integer,integer,text,text[])'::regprocedure);
 if md5(body)<>'80b8de19d7e2a20d7998675ba87b726c' then raise exception 'Unexpected freight_crm_page_before_enrichment definition; review migration'; end if;
 body:=replace(body,$old$position(lower(p_filters->>'region') in lower(c.region))>0$old$,$new$public.freight_crm_region_matches(c.region,(select public.freight_crm_region_terms(p_filters->>'region')))$new$);
 execute body;
 body:=pg_get_functiondef('public.freight_crm_page_legacy(jsonb,integer,integer,text,text[])'::regprocedure);
 if md5(body)<>'4fdef9dbf64639b087c39dcb25919b43' then raise exception 'Unexpected freight_crm_page_legacy definition; review migration'; end if;
 body:=replace(body,$old$position(lower($1->>'region') in lower(rc.region))>0$old$,$new$public.freight_crm_region_matches(rc.region,(select public.freight_crm_region_terms($1->>'region')))$new$);
 body:=replace(body,$old$position(lower($1->>'region') in lower(c.region))>0$old$,$new$public.freight_crm_region_matches(c.region,(select public.freight_crm_region_terms($1->>'region')))$new$);
 body:=replace(body,$old$position(lower($1->>'region') in lower(b.region))>0$old$,$new$public.freight_crm_region_matches(b.region,(select public.freight_crm_region_terms($1->>'region')))$new$);
 execute body;
end
$region_patch$;
