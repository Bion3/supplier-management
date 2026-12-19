do $$
declare
 s uuid := gen_random_uuid();
 first_id uuid := gen_random_uuid();
 next_id uuid := gen_random_uuid();
 customer_id uuid := gen_random_uuid();
 claim jsonb;
begin
 insert into public.suppliers values (s,'active','ops@example.test');
 insert into public.freight_mail_messages(id,supplier_id,recipient,purpose,subject,body) values
 (first_id,s,'ops@example.test','供应商询价','Quote','Please quote.'),(next_id,s,'ops@example.test','供应商合作','Introduction','Company details.');
 if public.freight_supplier_mail_reason(s,'ops@example.test')<>'' then raise exception 'Supplier falsely blocked'; end if;
 if (select status from public.freight_mail_prepare_batch(array[first_id],now()+interval '2 minutes'))<>'scheduled' then raise exception 'Supplier not scheduled'; end if;
 if public.freight_supplier_mail_reason(s,'ops@example.test')='' then raise exception 'Duplicate queue not blocked'; end if;
 if (select status from public.freight_mail_prepare_batch(array[next_id],now()+interval '2 minutes'))<>'draft' then raise exception 'Duplicate supplier scheduled'; end if;
 update public.freight_mail_messages set scheduled_at=now()-interval '1 second' where id=first_id;
 claim:=mail_private.worker('fixture-only','claim',first_id,'{"protocol":"2"}');
 if claim->'row'->>'status' is distinct from 'sending' then raise exception 'Supplier worker cannot claim'; end if;
 update public.suppliers set email='new@example.test' where id=s;
 if mail_private.worker('fixture-only','begin_smtp',first_id,jsonb_build_object('attempt_id',claim->'row'->>'attempt_id')) ? 'allowed' then
  raise exception 'Stale supplier mailbox reached SMTP'; end if;
 if (select status from public.freight_mail_messages where id=first_id)<>'failed' then raise exception 'Stale supplier message not marked failed'; end if;
 update public.suppliers set email='ops@example.test' where id=s;
 update public.freight_mail_messages set reply_status='拒绝联系' where id=first_id;
 if public.freight_supplier_mail_reason(s,'ops@example.test')='' then raise exception 'Supplier refusal not blocked'; end if;
 update public.freight_mail_messages set reply_status=null where id=first_id;
 insert into public.freight_mail_inbox values ('ops@example.test','bounce_invalid');
 if public.freight_supplier_mail_reason(s,'ops@example.test')='' then raise exception 'Permanent bounce not blocked'; end if;
 insert into public.freight_contacts values ('contact','company','邮箱','client@example.test','有效',true,null);
 insert into public.freight_mail_messages(id,company_id,contact_id,recipient,purpose,subject,body) values
 (customer_id,'company','contact','client@example.test','维护客户','Quote','Details.');
 if (select status from public.freight_mail_prepare_batch(array[customer_id],now()+interval '2 minutes'))<>'scheduled' then raise exception 'Customer-mail regression'; end if;
end $$;
