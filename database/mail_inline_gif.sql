-- Keep the existing digest/immutability and permissions. Only GIF gets a
-- larger bound; JPEG/PNG keep the original 280 KiB limit.
alter table public.freight_mail_inline_assets
 drop constraint freight_mail_inline_assets_mime_check,
 drop constraint freight_mail_inline_assets_data_check,
 drop constraint freight_mail_inline_asset_bytes,
 add constraint freight_mail_inline_assets_mime_check check (mime in ('image/jpeg','image/png','image/gif')),
 add constraint freight_mail_inline_assets_data_check check (
   char_length(data) between 16 and 1747628 and data ~ '^[A-Za-z0-9+/]+={0,2}$'
 ),
 add constraint freight_mail_inline_asset_bytes check (
   octet_length(decode(data,'base64')) between 12 and (case when mime='image/gif' then 1310720 else 286720 end)
   and id=encode(sha256(decode(data,'base64')),'hex')
   and case mime
     when 'image/jpeg' then substring(decode(data,'base64') from 1 for 3)=decode('ffd8ff','hex')
     when 'image/png' then substring(decode(data,'base64') from 1 for 8)=decode('89504e470d0a1a0a','hex')
     when 'image/gif' then substring(decode(data,'base64') from 1 for 6) in (decode('474946383761','hex'),decode('474946383961','hex'))
     else false end
 );
