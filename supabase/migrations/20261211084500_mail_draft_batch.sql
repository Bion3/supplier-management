-- Optional batch identity on newly saved drafts; no historical status or queue update.
alter table public.freight_mail_messages add column if not exists draft_batch_id uuid;
