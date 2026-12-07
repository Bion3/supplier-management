-- One HTTP call carries up to four existing keyset pages. This invoker wrapper
-- inherits the existing RPC allowlist and projects exactly the same fields.
-- No customer writes, access expansion, schema changes to CRM tables, or queue changes.
create or replace function public.freight_mail_directory_batch(p_kind text, p_after text default '', p_pages integer default 4)
returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
 cursor_id text := coalesce(p_after, '');
 records jsonb := '[]'::jsonb;
 chunk jsonb;
 count_rows integer;
begin
 if p_kind is null or p_kind not in ('companies','contacts') then
   raise exception 'invalid directory kind' using errcode = '22023';
 end if;
 for i in 1..least(4,greatest(1,coalesce(p_pages,4))) loop
   if p_kind = 'companies' then
     select coalesce(jsonb_agg(to_jsonb(p) order by p.id),'[]'::jsonb) into chunk from public.freight_mail_companies_after(cursor_id,1000) p;
   else
     select coalesce(jsonb_agg(to_jsonb(p) order by p.id),'[]'::jsonb) into chunk from public.freight_mail_contacts_after(cursor_id,1000) p;
   end if;
   count_rows := jsonb_array_length(chunk);
   records := records || chunk;
   if count_rows < 1000 then return jsonb_build_object('rows',records,'done',true); end if;
   cursor_id := (chunk -> (count_rows - 1)) ->> 'id';
 end loop;
 return jsonb_build_object('rows',records,'done',false);
end;
$$;
revoke all on function public.freight_mail_directory_batch(text,text,integer) from public, anon;
grant execute on function public.freight_mail_directory_batch(text,text,integer) to authenticated, service_role;
