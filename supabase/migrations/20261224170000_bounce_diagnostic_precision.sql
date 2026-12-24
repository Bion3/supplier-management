-- Provider notifications can carry the original subject (threaded views), not just
-- "邮件退信". Correlate a structured report with an actual prior send.
-- Never turn temporary connectivity failures or sender policy blocks into invalid addresses.
create or replace function freight_private.classify_bounce()
returns trigger language plpgsql security definer set search_path='' as $$
declare address text; diagnostic text; kind text; reason text; flat text;
 original_subject text; matches integer; matched uuid; existing_kind text;
begin
 if lower(coalesce(new.from_email,'')) <> 'mailer-daemon@feishu.cn' then return new; end if;
 if tg_op='INSERT' then
  select i.mail_kind into existing_kind from public.freight_mail_inbox i where i.id=new.id;
  if found then return new; end if; -- upsert conflicts must not replay contact changes
 end if;
 if tg_op='UPDATE' and old.body_text is not distinct from new.body_text then return new; end if;
 flat:=regexp_replace(coalesce(new.body_text,''),'[[:space:]]+',' ','g');
 if flat !~ '无法发送.*到以下收件人[：:]' or flat not like '%管理员诊断信息%' then return new; end if;
 address:=lower(substring(flat from '到以下收件人[：:][[:space:]]*收件人[[:space:]]*[：:]?[[:space:]]*([^[:space:]<>]+@[^[:space:]<>]+)[[:space:]]+原因'));
 if address is null or address='benjamin@eurasiago.com' or address !~ '^[^[:space:]<>@]+@[^[:space:]<>@]+[.][^[:space:]<>@]+$' then return new; end if;
 diagnostic:=split_part(flat,'管理员诊断信息',2);
 reason:=substring(flat from '原因[：:]?[[:space:]]+(.*?)解决方案');
 original_subject:=nullif(btrim(substring(flat from '无法发送[[:space:]]*["“](.*?)["”][[:space:]]*到以下收件人')),'');
 if original_subject is null then original_subject:=nullif(btrim(substring(flat from '无法发送[[:space:]]+(.*?)到以下收件人')),'');end if;
 -- Normalize only whitespace, not the meaning of the subject.
 select count(*),min(m.id::text)::uuid into matches,matched
 from public.freight_mail_messages m
 where m.status='sent' and lower(btrim(m.recipient))=address
 and m.sent_at between new.received_at-interval '7 days' and new.received_at
 and btrim(regexp_replace(m.subject,'[[:space:]]+',' ','g'))=original_subject;
 kind:=case
 when diagnostic ~* '(ip (address )?(is )?(block listed|blacklisted|blocked)|blocked sending ip|sending ip .*blacklist|reputation|ERS-DUL|spam|blacklist|blocked using|open relay|5[.]7[.]|SPF|DKIM|DMARC)' then 'bounce_policy'
 when diagnostic ~* '(5[.]1[.]1|user (unknown|not found|not exist)|no such user|recipient is not exist|doesn.t exist|dosn.t exist)' then 'bounce_invalid'
 when diagnostic ~* '(NXDOMAIN|ips list is empty)' then 'bounce_dns'
 when diagnostic ~* '(52[23][[:space:]]+(Origin Is Unreachable|Connection Timed Out)|origin is unreachable|connection timed out|(^|[^0-9])(4[0-9][0-9]|4[.][0-9][.][0-9])([^0-9]|$)|try again|greylist|mailbox full|5[.]2[.]2)' then 'bounce_temporary'
 else 'bounce_review' end;
 new.mail_kind:=kind;
 new.bounce_recipient:=address;
 new.bounce_reason:=coalesce(nullif(btrim(reason),''),'退信需核实')||' · '||left(diagnostic,1200);
 -- Unmatched/ambiguous notices are retained for review, never used to edit contacts.
 if matches<>1 or coalesce(new.risk->>'is_risk','false')='true' then
  new.mail_kind:='bounce_review';
  new.bounce_reason:='未唯一匹配原发送记录，需人工复核 · '||new.bounce_reason;
  return new;
 end if;
 update public.freight_mail_messages set delivery_status=kind where id=matched and delivery_status is distinct from kind;
 -- Only a definite address or DNS failure changes address status. Preserve opt-out
 -- and existing invalid states; never automatically reverse historic blocks.
 if kind in ('bounce_invalid','bounce_dns') then
  update public.freight_contacts set email_allowed=false,status=case when kind='bounce_invalid' then '失效' else status end,updated_at=now()
   where channel='邮箱' and lower(btrim(value))=address and (email_allowed is distinct from false or (kind='bounce_invalid' and status is distinct from '失效'));
  update public.freight_mail_messages set status='failed',error='确认地址或域名异常，停止发送'
   where lower(btrim(recipient))=address and status='scheduled';
 end if;
 return new;
end $$;
revoke all on function freight_private.classify_bounce() from public,anon,authenticated;
-- For unclassified legacy reports, a human may review and re-ingest the original;
-- do not blanket reclassify historical rows or release pre-existing suppression.
