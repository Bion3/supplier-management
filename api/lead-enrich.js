import {createCrmWebsitePreview} from '../server/crm-website-preview.js';
import {classifyWebsiteError} from '../src/lead-enrich-outcomes.js';
import {contactAlreadyChecked,contactClueKey} from '../server/contact-check.js';
import {createExhibitorContactCompletion} from '../server/exhibitor-contact-completion.js';
import {createMapDispatcher} from '../server/lead-map-dispatch.js';
import {createContactDrain} from '../server/lead-contact-drain.js';
import {researchWebsite} from '../server/lead-website-research.js';
const BASE='https://hcorkkudgicarsmexnqf.supabase.co';
const PUB='sb_publishable_nB2eShVqNNkND-zOSHYSnQ_Pf2xtBgp';
const reply=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
export async function POST(request){
 try{
  const probe=await request.clone().json().catch(()=>({}));
  if(probe?.action==='preview-crm-website')return createCrmWebsitePreview()(request,probe);
  if(probe?.action==='drain')return createContactDrain()(request);
  if(probe?.action==='start-map-job')return createMapDispatcher()(request);
  if(probe?.action==='enrich-exhibitor')return createExhibitorContactCompletion()(request);
  if(Number(request.headers.get('content-length')||0)>1024)return reply({error:'请求过大'},413);
  const token=(request.headers.get('authorization')||'').replace(/^Bearer\s+/i,'');
  if(!token)return reply({error:'请先登录 CRM'},401);
  const body=await request.json(),id=String(body.lead_id||'');
  if(!/^[0-9a-f-]{36}$/i.test(id))return reply({error:'企业候选 ID 无效'},400);
  const auth={apikey:PUB,Authorization:'Bearer '+token,'Content-Type':'application/json'};
  const rest=async(path,options={})=>{
   const response=await fetch(BASE+'/rest/v1/'+path,{...options,headers:{...auth,...options.headers},signal:AbortSignal.timeout(12000)});
   if(!response.ok)throw Error('数据库操作失败，请检查登录权限');return response.json().catch(()=>null);
  };
  const leads=await rest('lead_discovery_leads?id=eq.'+encodeURIComponent(id)+'&select=id,company_name,website,provider,contacts,source_evidence,crm_company_id,review_status,enrichment_result_category,enrichment_result_note,enrichment_checked_at&limit=1');
  if(leads.length!==1)return reply({error:'企业不存在或没有访问权限'},404);
  const lead=leads[0];
  if(!lead.website)return reply({error:'该企业没有官网，无法自动提取'},400);
  // Do not enrich Google Places records into a persistent independent business database.
  if(lead.provider==='google_places')return reply({error:'请先用独立来源核实网站，再持久化相关资料'},400);
  if(lead.review_status==='rejected')return reply({added:0,skipped:true,reason:'企业已标记不相关，不能自动补全'});
  const running=await rest('lead_enrich_jobs?select=status&lead_id=eq.'+encodeURIComponent(id)+'&status=in.(queued,running)&limit=1');
  if(running.length)return reply({added:0,skipped:true,reason:'官网补全任务正在后台排队或执行，无需重复领取'});

  const markOutcome=async(category,note)=>{
   await rest('lead_discovery_leads?id=eq.'+encodeURIComponent(id),{
    method:'PATCH',headers:{Prefer:'return=minimal'},
    body:JSON.stringify({enrichment_result_category:category,
      enrichment_result_note:String(note||'').slice(0,300),
      enrichment_checked_at:new Date().toISOString()})});
  };
  if(lead.enrichment_checked_at){
   return reply({added:0,skipped:true,reason:'已有补全记录：'+(lead.enrichment_result_note||lead.enrichment_result_category||'已检查')});
  }
  if(contactAlreadyChecked(lead)){
   await markOutcome('already_checked','历史官网已检查，无须重复采集；已有联系方式保留');
   return reply({added:0,skipped:true,reason:'历史官网已经检查'});
  }
  let researched;
  try{researched=await researchWebsite(lead.website);}
  catch(error){
   const message=String(error.message||'官网检查失败').slice(0,260);
   await markOutcome(classifyWebsiteError(message),message);
   return reply({error:message},422);
  }
  if(!researched.evidence.length){
   const message='无法安全访问官网：'+researched.errors.slice(0,2).join('；');
   await markOutcome(classifyWebsiteError(message),message);
   return reply({error:message},422);
  }
  const existing=Array.isArray(lead.contacts)?lead.contacts:[];
  const additions=researched.contacts.filter(c=>!existing.some(x=>x.type===c.type&&String(x.value).toLowerCase()===c.value.toLowerCase()));
  const updated=[...existing,...additions].slice(0,100);
  const evidence=[...(Array.isArray(lead.source_evidence)?lead.source_evidence:[]),...researched.evidence,{contact_check:contactClueKey(lead),checked_at:new Date().toISOString()}].slice(-60);
  // Never auto-approve. Existing manually approved lead moves back to pending review.
  await rest('lead_discovery_leads?id=eq.'+encodeURIComponent(id),{method:'PATCH',headers:{Prefer:'return=minimal'},body:JSON.stringify({contacts:updated,source_evidence:evidence,verification_status:'website_found_unverified',enrichment_result_category:additions.length?'new_contacts':'no_new_contacts',enrichment_result_note:additions.length?'获取 '+additions.length+' 条官网公开联系方式（待核实）':'官网已检查，未发现新增联系方式；保留原有记录',enrichment_checked_at:new Date().toISOString(),updated_at:new Date().toISOString()})});
  return reply({added:additions.length,total:updated.length,checked_pages:researched.checked_pages,errors:researched.errors,notice:'从公开官网提取，尚未经交叉验证；联系方式已同步客户档案，可继续跟进。'});
 }catch(e){return reply({error:e?.name==='TimeoutError'?'连接超时':e.message||'官网核实失败'},500);}
}
