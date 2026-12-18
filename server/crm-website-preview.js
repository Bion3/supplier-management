import {verifySession} from './session-auth.js';
import {researchWebsite} from './lead-website-research.js';
import {crmWebsiteCandidates,crmUnverifiedDomainHints,websiteForPreview,publicCrmContactCandidates} from '../src/crm-website-enrichment.js';

const BASE='https://hcorkkudgicarsmexnqf.supabase.co/rest/v1/';
const PUB='sb_publishable_nB2eShVqNNkND-zOSHYSnQ_Pf2xtBgp';
const reply=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store'}});
export function createCrmWebsitePreview({fetcher=fetch,check=verifySession,research=researchWebsite}={}){
 return async function preview(request,body){
  const token=(request.headers.get('authorization')||'').replace(/^Bearer\s+/i,'');
  try{
   if(!await check(token,fetcher))return reply({error:'请先登录 CRM'},401);
   const id=String(body.company_id||'');
   if(!/^[-\p{L}\p{N}_.:]{1,150}$/u.test(id)||typeof(body.website??'')!=='string'||String(body.website||'').length>500)return reply({error:'客户或官网参数无效'},400);
   const headers={apikey:PUB,Authorization:'Bearer '+token};
   async function read(table,fields,filter='id'){
    const query=new URLSearchParams({[filter]:'eq.'+id,select:fields,limit:filter==='id'?'1':'500'});
    const res=await fetcher(BASE+table+'?'+query,{headers,signal:AbortSignal.timeout(8000)});
    if(!res.ok)throw Error('无法读取客户档案，请检查 CRM 权限');
    return res.json();
   }
   const [company]=await read('freight_companies','id,company_name,region,source_refs');
   if(!company)return reply({error:'客户不存在或无访问权限'},404);
   const candidates=crmWebsiteCandidates(company);
   const website=websiteForPreview(company,body.website);
   if(body.website&&!website)return reply({error:'请输入有效的企业 HTTPS 官网，不要用社交平台或企业名录页'},400);
   const existing=await read('freight_contacts','channel,value,status','company_id');
   if(!website){const hints=candidates.length?candidates:crmUnverifiedDomainHints(existing);return reply({state:hints.length?'review':'no_website',candidates:hints,contacts:[]});}
   if(existing.length>=500)return reply({state:'review',website,candidates,contacts:[],reason:'联系方式较多，需单独核对'});
   if(['邮箱','电话'].every(ch=>existing.some(c=>c.channel===ch&&c.status!=='失效'&&String(c.value||'').trim())))return reply({state:'complete',website,candidates,contacts:[],reason:'已有邮箱和电话'});
   let result;try{result=await research(website);}catch{return reply({state:'failed',website,candidates,contacts:[],reason:'官网不可读取，可核对网址后重试'});}
   if(!result.evidence?.length)return reply({state:'failed',website,candidates,contacts:[],reason:'官网不可读取，可核对网址后重试'});
   const contacts=publicCrmContactCandidates(result.contacts||[],website,existing);
   return reply({state:contacts.length?'found':'checked',website,candidates,contacts,checked_pages:result.evidence.length});
  }catch{return reply({error:'读取客户资料失败，请稍后重试'},502);}
 };
}
