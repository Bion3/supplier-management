// Shared candidate rules for the CRM and its preview endpoint.
export function normalizeCrmWebsite(value){
 const s=String(value??'').trim();
 if(!s||s.length>500||!(/^(?:https:\/\/[A-Za-z0-9\u0080-\uffff]|[A-Za-z0-9\u0080-\uffff])/i.test(s))||s.includes('\\'))return null;
 try{
  const u=new URL(/^[A-Za-z][A-Za-z0-9+.-]*:/.test(s)?s:'https://'+s);
  const host=u.hostname.toLowerCase().replace(/\.$/,'');
  if(u.protocol!=='https:'||u.username||u.password||u.port||!/^(?:[a-z0-9-]+\.)+[a-z][a-z0-9-]*$/.test(host)||/\.(?:local|internal|test|invalid|example|localhost)$/.test(host))return null;
  if(/(?:^|\.)(?:google\.[a-z.]+|goo\.gl|linkedin\.com|facebook\.com|instagram\.com|jctrans\.com|wa\.me|wcanetwork\.com|wcaworld\.com)$/.test(host))return null;
  u.hostname=host;u.hash='';u.search='';return u.href;
 }catch{return null;}
}
const key=url=>new URL(url).hostname.replace(/^www\./,'');
export function crmWebsiteCandidates(company){
 const known=new Map();
 for(const ref of company?.source_refs||[]){
  if(!ref||typeof ref!=='object'||/google_places|google_maps|google maps/i.test([ref.source,ref.provider].filter(Boolean).join(' ')))continue;
  const url=normalizeCrmWebsite(ref.website);
  if(!url)continue;
  const explicit=ref.crm_website===true;
  const prior=known.get(key(url));
  if(!prior||explicit)known.set(key(url),{url,confirmed:explicit||!!prior?.confirmed,source:explicit?'档案已确认官网':'导入来源中的官网'});
 }
 return [...known.values()].sort((a,b)=>Number(b.confirmed)-Number(a.confirmed)).slice(0,8);
}

const consumer=/^(?:gmail\.com|googlemail\.com|outlook\.com|hotmail\.[a-z.]+|live\.[a-z.]+|msn\.com|yahoo\.[a-z.]+|icloud\.com|aol\.com|pm\.me|proton(?:mail)?\.com|qq\.com|163\.com|126\.com|sina\.com|mail\.ru|yandex\.[a-z.]+|gmx\.[a-z.]+|web\.de|foxmail\.com|wp\.pl|onet\.pl|interia\.pl|seznam\.cz|zoho(?:mail)?\.com|orange\.fr|iinet\.net\.au)$/i;
export function crmUnverifiedDomainHints(contacts){
 const hints=new Map();
 for(const c of contacts||[]){
  if(c.channel!=='邮箱'||c.status==='失效')continue;
  const raw=String(c.value||'').trim(),m=raw.match(/^[^\s@]+@([a-z0-9-]+(?:\.[a-z0-9-]+)+)$/i);
  if(!m||consumer.test(m[1]))continue;
  const url=normalizeCrmWebsite(m[1]);if(!url)continue;
  hints.set(key(url),{url,confirmed:false,source:'工作邮箱域名 · 仅供核对，不视为官网'});
  if(hints.size===5)break;
 }
 return [...hints.values()];
}

export function websiteForPreview(company,supplied=''){
 const candidates=crmWebsiteCandidates(company);
 if(supplied)return normalizeCrmWebsite(supplied);
 const confirmed=candidates.filter(c=>c.confirmed);
 return confirmed.length===1?confirmed[0].url:candidates.length===1?candidates[0].url:null;
}
export function contactKey(type,value){
 return type==='email'?String(value||'').trim().toLowerCase():String(value||'').replace(/[^0-9]/g,'').replace(/^00/,'');
}
const role=/^(?:info|office|contact|sales|commercial|service|customer[._-]?service|enquir(?:y|ies)|inquir(?:y|ies)|quotes?|booking|bookingdesk|operations?|dispatch|logistics|rail(?:freight)?|customs|warehouse|support|biuro|kontakt|sprzedaz|sekretariat|dispo|export|import)(?:[._+-][a-z0-9]+)*$/i;
export function publicCrmContactCandidates(items,website,contacts){
 const host=key(website),seen=new Set();
 const types={邮箱:'email',电话:'phone'};
 const present=new Set(contacts.filter(c=>c.status!=='失效'&&String(c.value||'').trim()).map(c=>types[c.channel]));
 for(const c of contacts){const t=types[c.channel];if(t)seen.add(t+':'+contactKey(t,c.value));}
 const results=[];
 for(const c of items){
  if(!['email','phone'].includes(c.type)||present.has(c.type))continue;
  const source=normalizeCrmWebsite(c.source_url);
  if(!source||key(source)!==host)continue;
  const value=String(c.value||'').trim(),identity=contactKey(c.type,value);
  if(c.type==='email'){
   const [local,domain,extra]=identity.split('@');
   if(extra||!role.test(local)||!(domain===host||domain?.endsWith('.'+host)))continue;
  }else if(identity.length<7||identity.length>15||!['official_website_structured_data','official_website_tel_link'].includes(c.source_type))continue;
  const unique=c.type+':'+identity;if(seen.has(unique))continue;seen.add(unique);
  results.push({type:c.type,value,source,channel:c.type==='email'?'邮箱':'电话',status:'待核实',email_allowed:false});
  if(results.length===12)break;
 }
 return results;
}
