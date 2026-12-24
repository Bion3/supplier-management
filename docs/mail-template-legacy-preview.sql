-- DRAFT: inspect all live metadata and compare before applying; never run blindly.
-- Known unmodified seed templates only. Custom and changed versions excluded.
with known(name,purpose,old_subject,old_body_literal,old_body_newlines,new_subject,new_body) as (values
($tpl$老客户需求回访$tpl$,$tpl$维护客户$tpl$,$tpl${{company}}近期运输需求沟通$tpl$,$tpl$您好{{name}}，\n\n想了解贵司近期是否有新的运输安排。我们可以针对{{routes}}的需求沟通线路、时效和报价。\n\n如有具体起运地、目的地、货物和计划时间，欢迎回复。\n\nBenjamin\nEurasiago\nbenjamin@eurasiago.com$tpl$,$tpl$您好{{name}}，

想了解贵司近期是否有新的运输安排。我们可以针对{{routes}}的需求沟通线路、时效和报价。

如有具体起运地、目的地、货物和计划时间，欢迎回复。

Benjamin
Eurasiago
benjamin@eurasiago.com$tpl$,$tpl${{company}} 运输计划沟通$tpl$,$tpl$您好 {{name}}，

我是 Eurasiago 的业务对接人员。如贵司近期有运输需求，请提供起运地、目的地、品名、重量、体积及计划日期，我们会按实际情况核对方案。

如不希望收到一般业务更新，请回复「退订」。$tpl$),
($tpl$中欧铁路开发$tpl$,$tpl$开发客户$tpl$,$tpl${{company}}中欧铁路运输需求沟通$tpl$,$tpl$您好{{name}}，\n\n我是Eurasiago的Benjamin，主要从事欧亚铁路和配套物流业务。想了解贵司是否有中欧铁路运输需求，以及是否方便与负责物流的同事沟通。\n\n如您愿意，可以回复起运地、目的地和货物信息，我们再讨论合适的方案。若不希望收到后续业务联系，请回复告知。\n\nBenjamin\nbenjamin@eurasiago.com$tpl$,$tpl$您好{{name}}，

我是Eurasiago的Benjamin，主要从事欧亚铁路和配套物流业务。想了解贵司是否有中欧铁路运输需求，以及是否方便与负责物流的同事沟通。

如您愿意，可以回复起运地、目的地和货物信息，我们再讨论合适的方案。若不希望收到后续业务联系，请回复告知。

Benjamin
benjamin@eurasiago.com$tpl$,$tpl${{company}} 中欧铁路运输对接$tpl$,$tpl$您好 {{name}}，

我们是 Eurasiago，提供中欧铁路整柜、拼箱及配套提送货服务。如有具体运输需求，请提供起运地、目的地、品名、重量、体积及货好日期，我们可核对适合的方案。

如不希望继续收到此类业务邮件，请回复「退订」，我们将停止联系。$tpl$),
($tpl$English introduction$tpl$,$tpl$开发客户$tpl$,$tpl$Rail freight enquiry for {{company}}$tpl$,$tpl$Hello {{name}},\n\nThis is Benjamin from Eurasiago. I would like to understand whether your company has any rail freight requirements between China and Europe or Central Asia.\n\nIf relevant, please share the origin, destination, cargo details and planned shipping date so we can discuss an appropriate option. If you prefer not to receive further business enquiries, please let me know by replying.\n\nBest regards,\nBenjamin\nbenjamin@eurasiago.com$tpl$,$tpl$Hello {{name}},

This is Benjamin from Eurasiago. I would like to understand whether your company has any rail freight requirements between China and Europe or Central Asia.

If relevant, please share the origin, destination, cargo details and planned shipping date so we can discuss an appropriate option. If you prefer not to receive further business enquiries, please let me know by replying.

Best regards,
Benjamin
benjamin@eurasiago.com$tpl$,$tpl$Rail freight enquiry for {{company}}$tpl$,$tpl$Hello {{name}},

I am contacting you from Eurasiago about rail freight between China and Europe or Central Asia. If you have a shipment to discuss, please share the origin, destination, cargo details and ready date so we can check options.

If you no longer wish to receive these business emails, reply "unsubscribe" and we will stop contacting you.$tpl$)
)
select t.id,t.name,md5(t.subject) subject_hash,md5(t.body) body_hash,k.new_subject,k.new_body from public.freight_mail_templates t join known k on t.name=k.name and t.purpose=k.purpose and t.subject=k.old_subject and (t.body=k.old_body_literal or t.body=k.old_body_newlines);

-- After reviewing exact IDs and hashes, use a transaction and require one updated row per verified ID.
-- Do not apply to a renamed/modified seed or unreviewed custom template.
