do $$
declare
 s uuid:=gen_random_uuid(); s2 uuid:=gen_random_uuid(); s3 uuid:=gen_random_uuid(); s4 uuid:=gen_random_uuid();
 m1 uuid:=gen_random_uuid(); m2 uuid:=gen_random_uuid(); m3 uuid:=gen_random_uuid(); m4 uuid:=gen_random_uuid(); m5 uuid:=gen_random_uuid();
begin
 insert into public.suppliers values(s,'active','same@example.test'),(s2,'pending','SAME@example.test'),
 (s3,'active','bounce@example.test'),(s4,'active','distinct@example.test');
 insert into public.freight_mail_inbox values ('bounce@example.test','bounce_invalid');
 if (select count(*) from public.freight_supplier_mail_scope(array[s,s2,s3,s4]) where reason='')<>3 then
  raise exception 'Scoped preview failed'; end if;
 insert into public.freight_mail_messages(id,supplier_id,recipient,purpose,subject,body) values
 (m1,s,'same@example.test','供应商询价','UK','Details'),
 (m2,s2,'same@example.test','供应商询价','UK','Details'),
 (m3,s3,'bounce@example.test','供应商询价','UK','Details'),
 (m4,s4,'distinct@example.test','供应商询价','UK','Details'),
 (m5,s4,'distinct@example.test','供应商询价','UK','[Fill in: cargo]');
 if (select count(*) from public.freight_supplier_mail_prepare_batch(array[m5,m1,m2,m3,m4],now()+interval '2 minutes') p where p.status='scheduled')<>2 then
  raise exception 'Only distinct verified mail without placeholders may queue'; end if;
 if (select m.status from public.freight_mail_messages m where m.id=m1)<>'scheduled' then raise exception 'Deterministic selection failed'; end if;
 if (select m.status from public.freight_mail_messages m where m.id=m4)<>'scheduled' then raise exception 'Second distinct recipient failed'; end if;
 if (select m.status from public.freight_mail_messages m where m.id=m5)<>'draft' then raise exception 'Unfilled template queued'; end if;
 if (select status from public.freight_supplier_mail_prepare_batch(array[m2],now()+interval '2 minutes'))<>'draft' then
  raise exception 'Existing queued recipient must not queue again'; end if;
 if has_function_privilege('anon','public.freight_supplier_mail_scope(uuid[])','execute') then raise exception 'Anon has scope access'; end if;
 if has_function_privilege('anon','public.freight_supplier_mail_prepare_batch(uuid[],timestamptz)','execute') then raise exception 'Anon has queue access'; end if;
end $$;
