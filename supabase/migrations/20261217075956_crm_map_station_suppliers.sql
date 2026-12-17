-- Internal map, strictly scoped to recorded local cities or documented terminal service.
create or replace function public.freight_map_station_places()
returns table(station_id text, country text, cities text[])
language sql immutable security invoker set search_path = '' as $$
 values
 ('xian', 'CN', array['西安','Xi''an','Xian','西安市']),
 ('zhengzhou', 'CN', array['郑州','Zhengzhou','郑州市']),
 ('wuhan', 'CN', array['武汉','Wuhan','武汉市']),
 ('yiwu', 'CN', array['义乌','Yiwu','义乌市']),
 ('shenzhen', 'CN', array['深圳','Shenzhen','深圳市']),
 ('alashankou', 'CN', array['阿拉山口','Alashankou','阿拉山口市']),
 ('khorgos', 'CN', array['霍尔果斯','Khorgos','Horgos','霍尔果斯市']),
 ('almaty', 'KZ', array['阿拉木图','Almaty','Алматы']),
 ('tashkent', 'UZ', array['塔什干','Tashkent','Ташкент','Toshkent']),
 ('aktau', 'KZ', array['阿克套','Aktau','Актау']),
 ('baku', 'AZ', array['巴库','Baku','Bakı']),
 ('tehran', 'IR', array['德黑兰','Tehran','تهران']),
 ('istanbul', 'TR', array['伊斯坦布尔','Istanbul','İstanbul']),
 ('moscow', 'RU', array['莫斯科','Moscow','Москва']),
 ('mala', 'PL', array['马拉舍维奇','Małaszewicze','马拉','Małaszewicze Małe','Małaszewicze Duże']),
 ('warsaw', 'PL', array['华沙','Warsaw','Warszawa','华沙市']),
 ('hamburg', 'DE', array['汉堡','Hamburg']),
 ('duisburg', 'DE', array['杜伊斯堡','Duisburg','杜堡']),
 ('paris', 'FR', array['巴黎','Paris']),
 ('milan', 'IT', array['米兰','Milan','Milano']),
 ('budapest', 'HU', array['布达佩斯','Budapest']),
 ('suzhou', 'CN', array['苏州','Suzhou','苏州市']),
 ('nanjing', 'CN', array['南京','Nanjing','南京市']),
 ('chengdu', 'CN', array['成都','Chengdu','成都市']),
 ('manzhouli', 'CN', array['满洲里','Manzhouli','满洲里市']),
 ('zabaikalsk', 'RU', array['后贝加尔斯克','Zabaykalsk','Zabaikalsk','Забайкальск']),
 ('erlian', 'CN', array['二连浩特','Erenhot','二连浩特市','Erlian']),
 ('zamynuud', 'MN', array['扎门乌德','Zamyn-Uud']),
 ('dostyk', 'KZ', array['多斯特克','Dostyk','Достык','德鲁日巴']),
 ('altynkol', 'KZ', array['阿腾科里','Altynkol','Алтынколь','阿尔滕科里']),
 ('brest', 'BY', array['布列斯特','Brest','Брест','Брэст']),
 ('minsk', 'BY', array['明斯克','Minsk','Мінск','Минск']),
 ('prague', 'CZ', array['布拉格','Prague','Praha']),
 ('rotterdam', 'NL', array['鹿特丹','Rotterdam']),
 ('munich', 'DE', array['慕尼黑','Munich','München','Muenchen']),
 ('verona', 'IT', array['维罗纳','Verona']),
 ('liege', 'BE', array['列日','Liège']),
 ('katowice', 'PL', array['卡托维兹','Katowice']),
 ('vienna', 'AT', array['维也纳','Vienna','Wien']),
 ('belgrade', 'RS', array['贝尔格莱德','Belgrade']),
 ('ashgabat', 'TM', array['阿什哈巴德','Ashgabat']),
 ('mary', 'TM', array['马雷','Mary']),
 ('london', 'GB', array['伦敦','London']),
 ('gdansk', 'PL', array['格但斯克','Gdańsk','格但斯克市','格丹斯克']),
 ('xuzhou', 'CN', array['徐州','Xuzhou','徐州市']),
 ('shijiazhuang', 'CN', array['石家庄','Shijiazhuang','石家庄市']),
 ('jinan', 'CN', array['济南','Jinan','济南市']),
 ('shenyang', 'CN', array['沈阳','Shenyang','沈阳市']),
 ('changchun', 'CN', array['长春','Changchun','长春市']),
 ('ulaanbaatar', 'MN', array['乌兰巴托','Ulaanbaatar']),
 ('sukhbaatar', 'MN', array['苏赫巴托尔','Sükhbaatar']),
 ('naushki', 'RU', array['纳乌什基','Naushki']),
 ('ulanude', 'RU', array['乌兰乌德','Ulan-Ude']),
 ('harbin', 'CN', array['哈尔滨','Harbin','哈尔滨市']),
 ('chita', 'RU', array['赤塔','Chita']),
 ('irkutsk', 'RU', array['伊尔库茨克','Irkutsk']),
 ('novosibirsk', 'RU', array['新西伯利亚','Novosibirsk']),
 ('yekaterinburg', 'RU', array['叶卡捷琳堡','Yekaterinburg','Екатеринбург','Ekaterinburg']),
 ('stpetersburg', 'RU', array['圣彼得堡','St. Petersburg','Saint Petersburg','Санкт-Петербург']),
 ('astrakhan', 'RU', array['阿斯特拉罕','Astrakhan']),
 ('atyrau', 'KZ', array['阿特劳','Atyrau']),
 ('beineu', 'KZ', array['别伊涅乌','Beyneu']),
 ('bereket', 'TM', array['别列克特','Bereket']),
 ('incheh', 'IR', array['因切布伦／阿基亚拉（埃特雷克）','Incheh Borun / Akyayla (Etrek)','Incheh Borun','Incheh Borun Railway Station','因切布伦']),
 ('makhachkala', 'RU', array['马哈奇卡拉','Makhachkala']),
 ('astara', 'IR', array['阿斯塔拉','Astara']),
 ('rasht', 'IR', array['拉什特','Rasht']),
 ('anzali', 'IR', array['安扎利','Bandar Anzali']),
 ('abbas', 'IR', array['阿巴斯港','Bandar Abbas','Bandar-e Abbas']),
 ('mumbai', 'IN', array['孟买','Mumbai','Bombay']),
 ('tbilisi', 'GE', array['第比利斯','Tbilisi']),
 ('kars', 'TR', array['卡尔斯','Kars']),
 ('poti', 'GE', array['波季港','Poti','波季']),
 ('constanta', 'RO', array['康斯坦察／欧洲','Constanța / Europe','Constanța','康斯坦察']),
 ('turkmenbashi', 'TM', array['土库曼巴希','Turkmenbashi']),
 ('bukhara', 'UZ', array['布哈拉','Bukhara']),
 ('sarakhs', 'TM', array['萨拉赫斯','Sarakhs','Sarahs']),
 ('torghundi', 'AF', array['托尔洪迪','Torghundi','Torghondi']),
 ('termez', 'UZ', array['铁尔梅兹','Termez']),
 ('mazar', 'AF', array['马扎里沙里夫','Mazar-i-Sharif']),
 ('kharlachi', 'PK', array['哈尔拉奇','Kharlachi']),
 ('karachi', 'PK', array['卡拉奇港','Karachi','卡拉奇']),
 ('kashgar', 'CN', array['喀什','Kashgar','喀什市']),
 ('islamabad', 'PK', array['伊斯兰堡','Islamabad']),
 ('gwadar', 'PK', array['瓜达尔港','Gwadar']),
 ('jebel', 'AE', array['杰贝阿里港','Jebel Ali','Jabal Ali','杰贝阿里','迪拜杰贝阿里']),
 ('riyadh', 'SA', array['利雅得','Riyadh']),
 ('jordan', 'JO', array['约旦（安曼）','Jordan (Amman)','Amman','安曼']),
 ('haifa', 'IL', array['海法港','Haifa','海法']),
 ('faw', 'IQ', array['法奥港','Al Faw','Al-Faw','法奥']),
 ('baghdad', 'IQ', array['巴格达','Baghdad']),
 ('mosul', 'IQ', array['摩苏尔','Mosul']),
 ('kyrgyz', 'KG', array[]::text[]),
 ('andijan', 'UZ', array['安集延','Andijan']),
 ('kuryk', 'KZ', array['库雷克港','Kuryk Port','Kuryk','库雷克']),
 ('alat', 'AZ', array['阿拉特港','Alat Port','Alat','Ələt','阿拉特']),
 ('herat', 'AF', array['赫拉特方向','Herat (direction)','Herat','赫拉特']),
 ('guiyang', 'CN', array['贵阳','Guiyang','贵阳市']),
 ('huaihua', 'CN', array['怀化','Huaihua','怀化市']),
 ('zhuzhou', 'CN', array['株洲','Zhuzhou','株洲市']),
 ('shanghai', 'CN', array['上海','Shanghai','上海市']),
 ('ningbo', 'CN', array['宁波','Ningbo','宁波市']),
 ('kunming', 'CN', array['昆明','Kunming','昆明市']),
 ('nanning', 'CN', array['南宁','Nanning','南宁市']),
 ('vientiane', 'LA', array['万象','Vientiane']),
 ('luangprabang', 'LA', array['琅勃拉邦','Luang Prabang']),
 ('bangkok', 'TH', array['曼谷','Bangkok']),
 ('laemchabang', 'TH', array['林查班港','Laem Chabang','林查班']),
 ('hanoi', 'VN', array['河内','Hanoi']),
 ('haiphong', 'VN', array['海防港','Hai Phong','Hải Phòng','海防']),
 ('hochiminh', 'VN', array['胡志明市','Ho Chi Minh City','Ho Chi Minh','Hồ Chí Minh','Saigon','西贡']),
 ('phnompenh', 'KH', array['金边','Phnom Penh']),
 ('sihanoukville', 'KH', array['西哈努克港','Sihanoukville']),
 ('yangon', 'MM', array['仰光','Yangon']),
 ('kualalumpur', 'MY', array['吉隆坡','Kuala Lumpur']),
 ('portklang', 'MY', array['巴生港','Port Klang']),
 ('singapore', 'SG', array['新加坡','Singapore']),
 ('jakarta', 'ID', array['雅加达','Jakarta']),
 ('surabaya', 'ID', array['泗水','Surabaya']),
 ('manila', 'PH', array['马尼拉','Manila']),
 ('bialapodlaska', 'PL', array['比亚瓦-波德拉斯卡','Biała Podlaska']),
 ('siedlce', 'PL', array['谢德尔采','Siedlce']),
 ('shymkent', 'KZ', array['奇姆肯特','Shymkent','Шымкент']),
 ('saryagash', 'KZ', array['萨雷阿加什','Saryagash','Сарыагаш']),
 ('mohan', 'CN', array['磨憨','Mohan','磨憨市']),
 ('boten', 'LA', array['磨丁','Boten']),
 ('astana', 'KZ', array['阿斯塔纳','Astana','Астана','Nur-Sultan']),
 ('bishkek', 'KG', array['比什凯克','Bishkek']),
 ('dushanbe', 'TJ', array['杜尚别','Dushanbe']),
 ('samarkand', 'UZ', array['撒马尔罕','Samarkand']),
 ('vladivostok', 'RU', array['符拉迪沃斯托克','Vladivostok']),
 ('khabarovsk', 'RU', array['哈巴罗夫斯克','Khabarovsk'])
$$;

create table public.freight_map_supplier_sources (
 station_id text not null,
 name text not null,
 service text not null,
 evidence_url text not null check (evidence_url like 'https://%'),
 checked_on date not null,
 evidence_verified boolean not null default false,
 evidence_scope text check (evidence_scope in ('local','specific_service')),
 check (not evidence_verified or evidence_scope is not null),
 primary key (station_id,name)
);
alter table public.freight_map_supplier_sources enable row level security;
revoke all on public.freight_map_supplier_sources from public,anon,authenticated;
grant select on public.freight_map_supplier_sources to authenticated;
grant all on public.freight_map_supplier_sources to service_role;
create policy freight_map_supplier_sources_staff_read on public.freight_map_supplier_sources
 for select to authenticated using (exists(select 1 from public.suppliers limit 1));

create or replace function public.freight_map_place_key(value text)
returns text language sql immutable strict security invoker set search_path = '' as $$
 select regexp_replace(translate(lower(btrim(value)), 'ąćęłńóśźżäöüčćšžéèáàíìùúûôîñãõ','acelnoszzaouccszeeaaiiuuuoinao'), '[[:space:].’''_-]+', '', 'g')
$$;

create or replace function public.freight_map_supplier_name_key(value text)
returns text language sql immutable strict security invoker set search_path = '' as $$
 select coalesce(nullif(regexp_replace(public.freight_map_place_key(value),
  '(spzoo|spolkaograniczonaodpowiedzialnoscia|gmbh|limited|ltd|llc|llp|jsc|sarl|sro|srl|inc|有限责任公司|有限公司)$',''),''),public.freight_map_place_key(value))
$$;

-- Match one station per request; no client-side bulk export.
create or replace function public.freight_map_supplier_candidates(p_station text)
returns table(station_id text, source_kind text, record_id text, name text, service text,
 state text, locality text, evidence_url text, priority int, evidence_verified boolean, evidence_scope text)
language sql stable security invoker set search_path = '' as $$
 with places as materialized (
  select * from public.freight_map_station_places() p where station_id=p_station
 ), countries as materialized (
  select country,public.freight_crm_country_terms(country) terms from (select distinct country from places) d
 ), keys as materialized (
  select station_id,c.country,c.terms,array_agg(distinct public.freight_map_place_key(city)) cities
  from places p join countries c using(country) cross join lateral unnest(p.cities) city
  group by 1,2,3
 ), suppliers_loc as materialized (
  select s.id::text id,s.company_name name,s.supplier_type service,s.status,s.city,s.country
  from public.suppliers s where s.status in ('active','pending') and nullif(trim(s.city),'') is not null
 ), crm as materialized (
  select c.id,c.company_name name,c.region,c.role,c.industry from public.freight_companies c
  where coalesce(c.status,'') not in ('失效','黑名单','停用','拒绝')
    and (c.role in ('同行','海外代理','供应商')
        or coalesce(c.industry,'') ~* '(物流|货代|货运|仓储|报关|清关|配送|供应链|logistic|forwarding|warehous|customs broker|spedition)')
 ), ex as materialized (
  select c.id,c.name,c.role,e.country,e.city,e.industry,e.source_url
  from public.freight_exhibitors e join crm c on c.id=e.crm_company_id
  where coalesce(e.status,'') <> '失效' and nullif(trim(e.city),'') is not null
 ), candidates as (
  select k.station_id,'supplier'::text source_kind,s.id,s.name,s.service,s.status,s.city,null::text url,
    case when s.status='active' then 0 else 10 end priority
  from suppliers_loc s join keys k on public.freight_map_place_key(s.city)=any(k.cities)
   and public.freight_crm_country_matches(s.country,k.terms)
  union all
  select k.station_id,'exhibitor',e.id,e.name,coalesce(nullif(e.industry,''),e.role),'candidate',e.city,
    case when e.source_url ~ '^https://' then e.source_url end,30
  from ex e join keys k on public.freight_map_place_key(e.city)=any(k.cities)
   and public.freight_crm_country_matches(e.country,k.terms)
  union all
  select k.station_id,'crm',c.id,c.name,coalesce(nullif(c.industry,''),c.role),'candidate',m.piece,null,20
  from crm c cross join lateral regexp_split_to_table(left(c.region,240),'[[:space:]]*[/,，／|·][[:space:]]*') as m(piece)
   join keys k on public.freight_map_place_key(m.piece)=any(k.cities)
    and public.freight_crm_country_matches(c.region,k.terms)
   where c.region !~* '(surrounding|metro(politan)?| area|都市圈|周边|周邊|大区|大區)'
  union all
  select v.station_id,'public',null,v.name,v.service,'candidate',null,v.evidence_url,40
  from public.freight_map_supplier_sources v join places p using(station_id)
 ), keyed as materialized (
  select c.*,public.freight_map_supplier_name_key(c.name) entity_key
  from candidates c where nullif(btrim(c.name),'') is not null
 ), dedup as (
  select distinct on (c.station_id,c.entity_key)
   c.station_id,c.entity_key,c.source_kind,c.id,c.name,c.service,c.status,c.city,c.url,c.priority
  from keyed c order by c.station_id,c.entity_key,c.priority,c.name,c.id,c.url
 ), evidence as (
  select distinct on (v.station_id,public.freight_map_supplier_name_key(v.name))
   v.station_id,public.freight_map_supplier_name_key(v.name) entity_key,v.evidence_url,v.evidence_scope,v.service
   from public.freight_map_supplier_sources v join places p using(station_id)
   where v.evidence_verified
   order by v.station_id,public.freight_map_supplier_name_key(v.name),
    (v.evidence_scope='local') desc,v.checked_on desc,v.evidence_url
 )
 select d.station_id,d.source_kind,d.id,d.name,coalesce(e.service,d.service),d.status,d.city,
   coalesce(e.evidence_url,d.url),d.priority,e.entity_key is not null,e.evidence_scope
 from dedup d left join evidence e using(station_id,entity_key)
$$;

create or replace function public.freight_map_station_suppliers(p_station text)
returns jsonb language sql stable security invoker set search_path = '' as $$
 with rows as materialized (
  select source_kind,record_id,name,service,state,locality,evidence_url,priority,evidence_verified,evidence_scope
  from public.freight_map_supplier_candidates(p_station)
  where p_station is not null
 ), first_fifty as (
  select * from rows order by evidence_verified desc,priority,name,record_id limit 50
 )
 select jsonb_build_object('total',(select count(*) from rows),
  'verified_total',(select count(*) from rows where evidence_verified),
  'rows',coalesce((select jsonb_agg(to_jsonb(first_fifty)-'priority' order by evidence_verified desc,priority,name,record_id) from first_fifty),'[]'::jsonb))
$$;

revoke all on function public.freight_map_station_places(),public.freight_map_place_key(text),public.freight_map_supplier_name_key(text),public.freight_map_supplier_candidates(text),public.freight_map_station_suppliers(text) from public,anon;
grant execute on function public.freight_map_station_places(),public.freight_map_place_key(text),public.freight_map_supplier_name_key(text),public.freight_map_supplier_candidates(text),public.freight_map_station_suppliers(text) to authenticated,service_role;
