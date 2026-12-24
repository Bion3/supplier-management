import {supplierReferenceTemplates} from './supplier-mail-templates.js';
import {mailContent,readRich,packRich} from './mail-content.js';
export const referenceTemplates=[
 {id:'reference-outreach-en',name:'参考 · English · 中欧铁路开发',purpose:'开发客户',language:'en',subject:'China–Europe rail freight for {{company}}',body:'Hello {{name}},\n\nI am contacting you from Eurasiago about China–Europe rail freight. We arrange full-container and consolidated shipments, with pickup and delivery options.\n\nIf you have a shipment to discuss, please share the origin, destination, cargo type, weight, volume and ready date. We can check the options for that shipment.\n\nIf you no longer wish to receive these business emails, reply “unsubscribe” and we will stop contacting you.'},
 {id:'reference-outreach-zh',name:'参考 · 中文 · 中欧铁路开发',purpose:'开发客户',language:'zh',subject:'{{company}} 中欧铁路运输对接',body:'您好 {{name}}，\n\n我是 Eurasiago 的业务对接人员。我们提供中欧铁路整柜、拼箱及配套提送货服务。\n\n如贵司有明确运输需求，请提供起运地、目的地、品名、重量、体积及货好日期，我们可按实际需求核对方案。\n\n如不希望继续收到此类业务邮件，请回复「退订」，我们将停止联系。'},
 {id:'reference-followup-en',name:'参考 · English · 客户跟进',purpose:'维护客户',language:'en',subject:'Shipment planning for {{company}}',body:'Hello {{name}},\n\nI am contacting you from Eurasiago about your transportation planning. If you have a China–Europe shipment to discuss, please share the origin, destination, cargo details and ready date, and we can review the available options.\n\nIf you prefer not to receive general shipment updates, reply “unsubscribe”.'},
 {id:'reference-followup-zh',name:'参考 · 中文 · 客户跟进',purpose:'维护客户',language:'zh',subject:'{{company}} 运输需求沟通',body:'您好 {{name}}，\n\n我是 Eurasiago 的业务对接人员，想与贵司沟通近期中欧运输安排。如有具体需求，欢迎提供起运地、目的地、货物信息及货好日期，我们会按实际情况核对方案。\n\n如不希望收到一般业务更新，请回复「退订」。'}
];
export function templateLanguage(t){return t.language||(/^\[EN\]/i.test(t.name)?'en':/^\[中文\]/.test(t.name)?'zh':/[\u3400-\u9fff]/.test(t.subject||'')?'zh':'en');}
export function templatePool(saved,purpose,language=''){return [...saved,...referenceTemplates,...supplierReferenceTemplates].filter(t=>t.purpose===purpose&&(!language||templateLanguage(t)===language)).map(t=>({...t,body:withoutLegacyTemplateSignature(t.body)}));}
export function assignTemplates(recipients,pool,random=Math.random){
 if(!pool.length)throw Error('请至少勾选一个随机发送模板。');
 return recipients.map(contact=>({contact,template:pool[Math.min(pool.length-1,Math.floor(Math.max(0,random())*pool.length))]}));
}

export function templateEditorPayload({name,language,purpose,subject,body}){
 const title=String(name||'').trim().replace(/^\[(?:EN|中文)\]\s*/i,'').trim();
 if(!title||title.length>100)throw Error('模板名称需为 1 至 100 个字符。');
 const topic=String(subject||'').trim();
 if(!topic||topic.length>200||/[\r\n]/.test(topic))throw Error('主题需为 1 至 200 个字符，且不能换行。');
 body=withoutLegacyTemplateSignature(body);
 if(!String(mailContent(body).text||'').trim())throw Error('请填写有效正文。');
 const prefix=language==='en'?'[EN] ':language==='zh'?'[中文] ':'';
 return {name:prefix+title,purpose,subject:topic,body};
}

// Remove only the old built-in Benjamin contact block, not introductions,
// custom text, campaign art, or the recipient's opt-out paragraph.
const legacyBlock=/\n\n(?:Best regards,\n)?(?:Benjamin\nEurasiago\s*[|｜]\s*(?:China–Europe rail freight|中欧铁路运输)|Benjamin\s*｜\s*Eurasiago)\nbenjamin@eurasiago\.com(?:\nwww\.eurasiago\.com)?(?=$|\n\n(?:If you prefer not to receive|If this is not relevant|To stop receiving|如不希望))/;
export function withoutLegacyTemplateSignature(body){
 const text=String(body??'');
 const strip=value=>value.replace(legacyBlock,'');
 const nodes=readRich(text);
 if(nodes===null)return strip(text);
 let changed=false;
 const visit=list=>list.map(node=>{
  if(typeof node==='string'){const cleaned=strip(node);changed||=cleaned!==node;return cleaned;}
  return node.children?{...node,children:visit(node.children)}:node;
 });
 const cleaned=visit(nodes);
 return changed?packRich(cleaned):text;
}
