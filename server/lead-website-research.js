import {lookup} from 'node:dns/promises';
import https from 'node:https';
import {isIP} from 'node:net';

function publicIPv4(address){
 if(isIP(address)!==4)return false;
 const p=address.split('.').map(Number);
 if(p[0]===0||p[0]===10||p[0]===127||p[0]>=224||p[0]===169&&p[1]===254||p[0]===172&&p[1]>=16&&p[1]<=31||p[0]===192&&p[1]===168||p[0]===100&&p[1]>=64&&p[1]<=127||p[0]===198&&p[1]>=18&&p[1]<=19||p[0]===192&&p[1]===0&&p[2]===0||p[0]===192&&p[1]===0&&p[2]===2||p[0]===198&&p[1]===51&&p[2]===100||p[0]===203&&p[1]===0&&p[2]===113)return false;
 return true;
}
export function websiteUrl(value){
 try{
  const url=new URL(String(value||''));
  if(url.protocol!=='https:'||url.username||url.password||url.port&&url.port!=='443'||url.hostname.length>253||!url.hostname.includes('.')||isIP(url.hostname)||url.hostname.toLowerCase().endsWith('.local'))return null;
  url.hash='';return url;
 }catch{return null;}
}
function readHtml(url,address){
 return new Promise((resolve,reject)=>{
  const req=https.request({hostname:address,port:443,path:url.pathname+url.search,method:'GET',servername:url.hostname,headers:{Host:url.hostname,'User-Agent':'EurasiagoLeadResearch/1.0 (+https://eurasiago.com; business-contact research)','Accept':'text/html','Accept-Encoding':'identity'},timeout:7000,rejectUnauthorized:true},res=>{
   if([301,302,303,307,308].includes(res.statusCode)&&res.headers.location){res.resume();resolve({redirect:String(res.headers.location)});return;}
   if(res.statusCode!==200){res.resume();reject(Error('HTTP '+res.statusCode));return;}
   if(!/text\/html/i.test(String(res.headers['content-type']||''))){res.resume();reject(Error('非 HTML 页面'));return;}
   const parts=[];let size=0;
   res.on('data',part=>{size+=part.length;if(size>500000){const excess=size-500000;parts.push(part.subarray(0,Math.max(0,part.length-excess)));resolve({html:Buffer.concat(parts).toString('utf8'),truncated:true});req.destroy();return;}parts.push(part);});
   res.on('end',()=>resolve({html:Buffer.concat(parts).toString('utf8')}));
  });
  req.on('timeout',()=>req.destroy(Error('页面读取超时')));req.on('error',reject);req.end();
 });
}
export function selectPublicIPv4(records){
 const ipv4=records.filter(r=>isIP(r.address)===4);
 const usable=ipv4.filter(r=>publicIPv4(r.address));
 if(!ipv4.length||usable.length!==ipv4.length)throw Error('网站地址不符合安全访问要求');
 return usable[0].address;
}
async function fetchSafe(url,hops=0){
 let records;
 try{records=await lookup(url.hostname,{all:true,verbatim:true});}
 catch(e){
  if((e.code==='EBUSY'||e.code==='EAI_AGAIN')&&hops<3){
   await new Promise(resolve=>setTimeout(resolve,180));
   records=await lookup(url.hostname,{all:true,verbatim:true});
  }else throw e;
 }
 const result=await readHtml(url,selectPublicIPv4(records));
 if(!result.redirect)return result.html;
 if(hops>=3)throw Error('HTTP 重定向次数过多');
 const next=websiteUrl(new URL(result.redirect,url).href);
 const base=host=>host.toLowerCase().replace(/^www\./,'');
 if(!next||base(next.hostname)!==base(url.hostname))throw Error('HTTP 重定向指向其他域名，需人工复核');
 return fetchSafe(next,hops+1);
}
function decode(s){return s.replace(/&#(\d+);/g,(_,n)=>String.fromCharCode(+n)).replace(/&commat;/g,'@').replace(/&amp;/g,'&');}
function getContactLinks(html,base){
 const links=[];const rx=/<a\b[^>]*href\s*=\s*["']([^"'<>]{1,400})["'][^>]*>/gi;let m;
 while((m=rx.exec(html))&&links.length<8){
  try{const u=new URL(decode(m[1]),base);if(u.origin!==base.origin||!/contact|kontakt|kontakty|impressum|about|ueber-uns|über-uns|team|legal|contatti|contacto|iletisim|联系我们|联络|контакт/i.test(decodeURIComponent(u.pathname))||!websiteUrl(u.href))continue;
   if(!links.some(x=>x.href===u.href))links.push(u);
  }catch{}
 }
 return links;
}
function extract(html,url){
 const found=[];
 function add(type,value,source='official_website'){
  value=decode(String(value||'')).trim().replace(/^[\s:]+|[\s.,;]+$/g,'');
  if(value.length<5||value.length>120)return;
  if(type==='email'&&!/^[^\s@]+@[^\s@]+\.[A-Z]{2,}$/i.test(value))return;
  if(type==='phone'&&value.replace(/\D/g,'').length<6)return;
  const existing=found.find(c=>c.type===type&&c.value.toLowerCase()===value.toLowerCase());
  if(existing){if(source==='official_website_structured_data')existing.source_type=source;return;}
  found.push({type,value,source_url:url.href,source_type:source,verification:'unverified'});
 }
 for(const match of html.matchAll(/href\s*=\s*["']mailto:([^"'?<>\s]+)(?:\?[^"']*)?["']/gi)){
  try{add('email',decodeURIComponent(match[1]));}catch{add('email',match[1]);}
 }
 for(const match of decode(html).matchAll(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi))add('email',match[0]);
 for(const match of html.matchAll(/href\s*=\s*["']tel:([^"'<>]+)["']/gi)){
  try{add('phone',decodeURIComponent(match[1]),'official_website_tel_link');}catch{add('phone',match[1],'official_website_tel_link');}
 }
 // Schema.org JSON-LD Organization/LocalBusiness can carry official published contacts.
 // Parse only objects from the same page, never follow third-party URLs embedded in JSON-LD.
 const scripts=html.matchAll(/<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]{1,50000}?)<\/script>/gi);
 function walk(item,depth=0){
  if(depth>4||!item||typeof item!=='object')return;
  if(Array.isArray(item)){for(const value of item.slice(0,30))walk(value,depth+1);return;}
  const allowed=/Organization|LocalBusiness|Corporation|ProfessionalService|ContactPoint/i.test(
   Array.isArray(item['@type'])?item['@type'].join(' '):String(item['@type']||''));
  if(allowed){
   for(const key of ['email','telephone']){
    const v=item[key];
    for(const value of (Array.isArray(v)?v:[v]).slice(0,8)){
     if(typeof value==='string')add(key==='email'?'email':'phone',value.replace(/^mailto:|^tel:/i,''),'official_website_structured_data');
    }
   }
  }
  for(const key of ['@graph','contactPoint','department','parentOrganization'])if(item[key])walk(item[key],depth+1);
 }
 for(const m of scripts){try{walk(JSON.parse(m[1]));}catch{}}
 return found.filter(c=>c.type!=='email'||!c.value.match(/\.(png|jpg|svg|webp)$/i)).slice(0,30);
}
export function extractWebsiteContactsForTest(html,website){
 return extract(String(html),new URL(website));
}

export async function researchWebsite(website,{requestRead=fetchSafe}={}){
 const home=websiteUrl(website);if(!home)throw Error('目前只支持正常的 HTTPS 企业官网');
 // Reduce scope to public homepage and at most two linked pages, same origin only.
 const root=new URL('/',home),pages=[home];const seen=new Set(),contacts=[],evidence=[],errors=[];
 for(let i=0;i<pages.length&&seen.size<3;i++){
  const url=pages[i];if(seen.has(url.href))continue;seen.add(url.href);
  try{
   const html=await requestRead(url),items=extract(html,url);evidence.push({url:url.href,found:items.length,checked_at:new Date().toISOString()});
   for(const item of items)if(!contacts.some(x=>x.type===item.type&&x.value.toLowerCase()===item.value.toLowerCase()))contacts.push(item);
   if(i===0||(url.pathname==='/'&&seen.size<=2)){
    const linked=getContactLinks(html,url).slice(0,2);
    for(const link of linked)pages.push(link);
    // Some websites do not link Contact / Impressum in crawlable markup.
    // Only probe a couple of same-origin conventional pages if no contact links were found.
    if(!linked.length)for(const path of ['/kontakt','/impressum'])pages.push(new URL(path,root));
   }
  }catch(e){errors.push(url.href+': '+e.message);
   if(i===0&&url.pathname!=='/'&&!seen.has(root.href))pages.push(root);
  }
 }
 return {contacts:contacts.slice(0,40),evidence,errors,checked_pages:seen.size};
}
