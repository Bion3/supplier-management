import {isSupplierPurpose,validateSupplierMail,supplierBatchLimit} from '../src/supplier-mail.js';
import {verifyPendingContacts} from './mail-contact-verification.js';
import {deliveryContent} from './mail-delivery-content.js';
import {mailAssetIds} from '../src/mail-content.js';
import {mailAssetQuery,isMailAsset} from '../src/mail-asset-model.js';
import {queueOptions} from '../src/mail-rules.js';
import {mailContactReason,validEmail,validateMail} from '../src/mail-model.js';
import {mailExclusionReason} from '../src/crm-model.js';
const base='https://hcorkkudgicarsmexnqf.supabase.co';
const key='sb_publishable_nB2eShVqNNkND-zOSHYSnQ_Pf2xtBgp';
export const sender='benjamin@eurasiago.com';
export function smtpOptions(password){return {host:'smtp.feishu.cn',port:465,secure:true,auth:{user:sender,pass:password},tls:{minVersion:'TLSv1.2'},connectionTimeout:15000,greetingTimeout:15000,socketTimeout:30000,disableFileAccess:true,disableUrlAccess:true,logger:false,debug:false};}
export function makeService({fetcher=fetch,createTransport,password=process.env.SMTP_PASSWORD,workerSecret=process.env.MAIL_WORKER_SECRET}={}){
 async function request(path,token,options={}){const res=await fetcher(base+path,{...options,headers:{apikey:key,Authorization:'Bearer '+token,'Content-Type':'application/json',...options.headers},signal:AbortSignal.timeout(15000)});const data=await res.json().catch(()=>null);if(!res.ok){
  if(data?.message==='退信保护已暂停开发信，请先核实发信信誉和退信记录')throw Error(data.message);
  if(data?.message==='自动营销正在发送、结果待核实或30天内已发送，已阻止重复开发信')throw Error(data.message);
  throw Error('账号权限或数据库请求失败。');
 }return data;}
 // Authorization is reused only within this service instance (one HTTP request).
 const authorized=new Map();
 async function authorize(token){
  if(!token)throw Error('请先登录。');
  if(!authorized.has(token)){const promise=(async()=>{const user=await request('/auth/v1/user',token);const access=await request('/rest/v1/freight_mail_access?user_id=eq.'+encodeURIComponent(user.id)+'&select=user_id',token);if(access.length!==1)throw Error('账号未获邮件系统权限。');return user;})();authorized.set(token,promise);promise.catch(()=>{if(authorized.get(token)===promise)authorized.delete(token);});}
  return authorized.get(token);
 }
 async function patch(id,data,token,attempt){const rows=await request('/rest/v1/freight_mail_messages?id=eq.'+encodeURIComponent(id)+'&status=eq.sending&attempt_id=eq.'+encodeURIComponent(attempt),token,{method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify(data)});if(rows.length!==1)throw Error('发送尝试已变化，请核对记录。');}
 async function checkCompany(companyId,token){
  const rows=await request('/rest/v1/freight_companies?id=eq.'+encodeURIComponent(companyId||'')+'&select=id,development_stage,source_refs',token);
  if(rows.length!==1)throw Error('客户公司资料不存在。');
  const reason=mailExclusionReason(rows[0]);if(reason)throw Error(reason);
 }
 async function check(d,token){if(d.supplier_id||isSupplierPurpose(d.purpose))throw Error('供应商邮件请通过后台队列提交。');validateMail(d.subject,d.body);if(!validEmail(d.recipient))throw Error('收件邮箱格式无效。');
  if(d.purpose==='测试'){if(d.recipient.toLowerCase()!==sender)throw Error('测试邮件只允许发给发信邮箱自身。');}
  else{await checkCompany(d.company_id,token);const c=await request('/rest/v1/freight_contacts?id=eq.'+encodeURIComponent(d.contact_id||'')+'&select=*',token);if(c.length!==1||c[0].company_id!==d.company_id||mailContactReason(c[0])||c[0].value.trim().toLowerCase()!==d.recipient.toLowerCase())throw Error('收件人无效或不允许发送。');
   const banned=await request('/rest/v1/rpc/freight_mail_email_blocked',token,{method:'POST',body:JSON.stringify({p_email:d.recipient})});
   if(typeof banned!=='boolean')throw Error('无法确认邮箱停发状态。');
   if(banned)throw Error('该邮箱已停止邮件联系。');
  }

 }
 async function rules(token){const rows=await request('/rest/v1/freight_mail_rules?id=eq.1&select=*',token);if(rows.length!==1)throw Error('发送规则读取失败');return rows[0];}
 async function schedule(id,date,token,enqueue){
  const user=await authorize(token);if(!password||!workerSecret)throw Error('定时发信配置尚未完成');
  const scheduled=new Date(date);if(!Number.isFinite(scheduled.getTime())||scheduled.getTime()<=Date.now())throw Error('请选择未来的发送时间。');
  const drafts=await request('/rest/v1/freight_mail_messages?id=eq.'+encodeURIComponent(id)+'&select=*',token);if(drafts.length!==1||drafts[0].status!=='draft')throw Error('只可安排未发送草稿。');await check(drafts[0],token);
  const scheduled_at=scheduled.toISOString(),rows=await request('/rest/v1/freight_mail_messages?id=eq.'+encodeURIComponent(id)+'&status=eq.draft',token,{method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify({status:'scheduled',scheduled_at,owner_id:user.id,error:null})});if(rows.length!==1)throw Error('草稿已被其他请求处理。');
  try{await enqueue('freight-mail',{id},queueOptions(id,scheduled_at));}catch{await request('/rest/v1/freight_mail_messages?id=eq.'+encodeURIComponent(id)+'&status=eq.scheduled&scheduled_at=eq.'+encodeURIComponent(scheduled_at),token,{method:'PATCH',body:JSON.stringify({status:'draft',scheduled_at:null})}).catch(()=>{});throw Error('定时队列未能建立，请刷新草稿状态后重试。');}
  return {status:'scheduled',scheduled_at};
 }
 async function prepareBatch(ids,date,token){await authorize(token);if(!password||!workerSecret)throw Error('定时发信配置尚未完成');
  const companies=new Set(), checkedAssets=new Set();let supplierDrafts=0;for(let i=0;i<ids.length;i+=100){const drafts=await request('/rest/v1/freight_mail_messages?id=in.'+encodeURIComponent('('+ids.slice(i,i+100).join(',')+')')+'&status=eq.draft&select=id,company_id,supplier_id,purpose,subject,recipient,body',token);
   for(const draft of drafts){
    try{
     if(draft.supplier_id||isSupplierPurpose(draft.purpose)){
      if(ids.length>supplierBatchLimit||!draft.supplier_id||!isSupplierPurpose(draft.purpose))throw Error('无效的供应商批次或超过每批上限。');
      supplierDrafts++;
      validateSupplierMail(draft.subject,draft.body);
     }else validateMail(draft.subject,draft.body);
     if(!validEmail(draft.recipient))throw Error('收件邮箱格式无效。');
    }catch(error){
     throw Error('批量预检失败：草稿 '+draft.id+'，'+error.message+' 本批尚未入队。');
    }
    if(draft.purpose!=='测试'&&!draft.supplier_id)companies.add(draft.company_id);
    const missing=mailAssetIds(draft.body).filter(id=>!checkedAssets.has(id));
    if(!missing.length)continue;
    const assets=await request('/rest/v1/'+mailAssetQuery(missing),token);
    for(const id of missing){
     const asset=assets.find(item=>item.id===id);
     if(!isMailAsset(asset))throw Error('批量预检失败：正文图片缺失或格式无效，请重新插入后提交。');
     checkedAssets.add(id);
    }
   }
  }
  if(supplierDrafts&&supplierDrafts!==ids.length)throw Error('供应商邮件不能与客户邮件混合提交；请检查草稿状态。');
  const companyIds=[...companies];for(let i=0;i<companyIds.length;i+=100){const batch=companyIds.slice(i,i+100),rows=await request('/rest/v1/freight_companies?id=in.'+encodeURIComponent('('+batch.join(',')+')')+'&select=id,development_stage,source_refs',token);if(rows.length!==batch.length)throw Error('部分客户公司资料不存在。');for(const row of rows){const reason=mailExclusionReason(row);if(reason)throw Error(reason);}}
  return request('/rest/v1/rpc/'+(supplierDrafts?'freight_supplier_mail_prepare_batch':'freight_mail_prepare_batch'),token,{method:'POST',body:JSON.stringify({p_ids:ids,p_scheduled_at:date})});}
 async function restoreBatch(ids,date,token){await authorize(token);return request('/rest/v1/rpc/freight_mail_restore_batch',token,{method:'POST',body:JSON.stringify({p_ids:ids,p_scheduled_at:date})});}
 async function cancel(id,token){await authorize(token);const rows=await request('/rest/v1/freight_mail_messages?id=eq.'+encodeURIComponent(id)+'&status=eq.scheduled',token,{method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify({status:'draft',scheduled_at:null})});if(rows.length!==1)throw Error('邮件已开始处理或定时任务已取消。');return {status:'draft'};}
 async function send(id,token){
  await authorize(token);if(!password)throw Error('尚未配置飞书邮箱专用密码 SMTP_PASSWORD。');
  const drafts=await request('/rest/v1/freight_mail_messages?id=eq.'+encodeURIComponent(id)+'&select=*',token);if(drafts.length!==1||drafts[0].status!=='draft')throw Error('只可发送待发送草稿；请勿重复点击。');
  const d=drafts[0];await check(d,token);
  const content=await deliveryContent(d.body,ids=>request('/rest/v1/'+mailAssetQuery(ids),token));
  const claimed=await request('/rest/v1/rpc/freight_mail_claim',token,{method:'POST',body:JSON.stringify({p_id:id})});if(claimed.length!==1)throw Error('邮件已由其他请求处理，请刷新记录。');
  const row=claimed[0];if(row.subject!==d.subject||row.body!==d.body||row.recipient!==d.recipient||row.contact_id!==d.contact_id||row.purpose!==d.purpose||row.company_id!==d.company_id){await patch(id,{status:'failed',error:'草稿在发送前已修改，请重新预览并新建草稿。'},token,row.attempt_id);throw Error('草稿已修改，请重新预览。');}
  let info;const transport=createTransport(smtpOptions(password));
  try{info=await transport.sendMail({from:{name:'Benjamin · Eurasiago',address:sender},replyTo:sender,to:row.recipient,subject:row.subject,...content,messageId:`<${id}@eurasiago.com>`});if(!info.accepted?.length)throw Object.assign(Error('收件人被服务器拒绝'),{code:'EENVELOPE'});}
  catch(e){const failed=['EAUTH','EENVELOPE','EDNS'].includes(e.code)||(e.responseCode>=400&&e.responseCode<600);const message=failed?'发信服务器拒绝或连接失败，请检查邮箱配置。':'发送结果不确定，请先检查飞书已发送邮件，避免重复发送。';await patch(id,{status:failed?'failed':'unknown',error:message},token,row.attempt_id).catch(()=>{});throw Error(message);}
  finally{transport.close?.();}
  try{await patch(id,{status:'sent',sent_at:new Date().toISOString(),message_id:info.messageId,error:null},token,row.attempt_id);}catch{throw Error('服务器已接受邮件，但发送记录更新失败。请检查飞书邮件，勿重复发送。');}
  return {status:'sent',message_id:info.messageId};
 }
 async function verifyContacts(entries,token){await authorize(token);return verifyPendingContacts(entries,(path,options)=>request(path,token,options));}
 return {authorize,verifyContacts,send,schedule,prepareBatch,restoreBatch,cancel,rules,configured:!!password};
}
