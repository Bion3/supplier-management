-- Isolated schema contract for testing the supplier-mail migration, never run in production.
create role anon;
create role authenticated;
create schema auth;
create schema mail_private;
create function auth.uid() returns uuid language sql stable as $$select '12345678-1234-1234-1234-123456789000'::uuid$$;
create table public.suppliers(id uuid primary key,status text,email text);
create table public.freight_mail_access(user_id uuid);
insert into public.freight_mail_access select auth.uid();
create table public.freight_contacts(id text,company_id text,channel text,value text,status text,email_allowed boolean,mail_send_reviewed_at timestamptz);
create function public.freight_mail_contact_ready(status text,allowed boolean,reviewed timestamptz)
returns boolean language sql as $$select allowed and (status='有效' or reviewed is not null)$$;
create table public.freight_mail_inbox(bounce_recipient text,mail_kind text);
create table public.freight_mail_rules(id integer,daily_limit integer);
insert into public.freight_mail_rules values(1,200);
create table mail_private.worker_credentials(id integer,secret_hash text);
insert into mail_private.worker_credentials select 1,encode(sha256(convert_to('fixture-only','UTF8')),'hex');
create function mail_private.pause_until(sender text) returns timestamptz language sql as $$select null::timestamptz$$;
create table public.freight_mail_templates(purpose text not null check(purpose in ('维护客户','开发客户')));
create table public.freight_mail_messages(
 id uuid primary key,company_id text,contact_id text,recipient text,
 purpose text not null check(purpose in ('维护客户','开发客户','测试')),subject text,body text,
 status text not null default 'draft',owner_id uuid default auth.uid(),error text,
 scheduled_at timestamptz,send_started_at timestamptz,sent_at timestamptz,
 sender_address text,attempt_id uuid,send_stage text,message_id text,delivery_status text,reply_status text);
