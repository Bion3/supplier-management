create role anon;
create role authenticated;
create role service_role;
create table public.freight_companies(id text, region text, current_routes text, historical_routes text[], notes text);
create table public.freight_shipments(company_id text, origin text, destination text);
create table public.freight_booking_orders(company_id uuid, status text, destination text);
create function public.freight_crm_page(jsonb,integer,integer,text,text[])
returns jsonb language sql as $$
 select jsonb_build_object('filters',$1,'offset',$2,'limit',$3,'mode',$4,'ids',(select array_agg(id order by id) from unnest($5) id));
$$;
insert into freight_companies values
 ('CN-rail','中国/ Shanghai','China → Tehran',null,null),
 ('IR-address','Iran / Tehran',null,null,'伊朗商会名录'),
 ('EU-rail','中国','Chengdu → Hamburg',array['华沙'],null),
 ('historical','中国',null,array['西安 → 伊朗'],null),
 ('doc','中国',null,null,'【大客户线索】用户提供货物单据，存有中国至伊朗的询价线索。'),
 ('loose','中国',null,null,'伊朗相关展商待确认'),
 ('boundary','中国','Tirana',null,null);
insert into freight_shipments values ('shipment','西安','Bandar Abbas'),('shipment','西安','Tehran');
insert into freight_booking_orders values
 ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','confirmed','德黑兰'),
 ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb','cancelled','伊朗'),
 ('cccccccc-cccc-cccc-cccc-cccccccccccc','草稿','伊朗');
