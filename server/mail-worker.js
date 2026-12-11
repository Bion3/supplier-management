import {deliveryContent} from './mail-delivery-content.js';
import {smtpOptions,sender} from './mail-service.js';
import {validateMail,validEmail} from '../src/mail-model.js';
import {queueOptions} from '../src/mail-rules.js';
const url='https://hcorkkudgicarsmexnqf.supabase.co/rest/v1/rpc/freight_mail_worker';
const key='sb_publishable_nB2eShVqNNkND-zOSHYSnQ_Pf2xtBgp';
export function makeWorker({fetcher=fetch,enqueue,createTransport,secret=process.env.MAIL_WORKER_SECRET,password=process.env.SMTP_PASSWORD,now=()=>Date.now()}={}){
 async function request(stage,id,endpoint,payload){
  try{
   if(!secret)throw Error('Worker configuration missing');
   const response=await fetcher(endpoint,{
    method:'POST',headers:{apikey:key,'Content-Type':'application/json'},
    body:JSON.stringify({p_secret:secret,p_id:id,...payload}),signal:AbortSignal.timeout(15000)
   });
   if(!response.ok)throw Object.assign(Error('Worker database request failed'),{code:'HTTP_'+response.status});
   return await response.json();
  }catch(error){
   console.error('Mail worker request failed',{id,stage,code:error.code||error.name});
   throw error;
  }
 }
 function rpc(action,id,result={}){
  return request(action==='finish'?'finish:'+result.status:action,id,url,{p_action:action,p_result:result});
 }
 async function inlineAssets(id){
  try{
   return await request('inline_assets',id,url+'_inline_assets',{});
  }catch(error){
   const reason=error.name==='TimeoutError'?'读取正文图片超时': '读取正文图片接口失败';
   throw Object.assign(Error(reason),{assetReadFailure:true});
  }
 }
 async function later(id,date){await enqueue('freight-mail',{id},queueOptions(id,date,now()));}
 return async function process(message){if(!/^[0-9a-f-]{36}$/i.test(message.id||''))return;
  const data=await rpc('get',message.id);if(data.in_progress_until){await later(message.id,data.in_progress_until);return;}if(!data.row)return;const row=data.row;
  if(new Date(row.scheduled_at).getTime()>now()){await later(row.id,row.scheduled_at);return;}
  if(!password)throw Error('SMTP configuration missing');
  try{validateMail(row.subject,row.body);if(!validEmail(row.recipient))throw Error('Invalid recipient');}catch{throw Error('Invalid scheduled mail');}
  const claimed=await rpc('claim',row.id,{protocol:'2'});if(claimed.deferred_until){await later(row.id,claimed.deferred_until);return;}if(claimed.not_due){await later(row.id,claimed.not_due);return;}if(!claimed.row)return;
  const m=claimed.row;try{validateMail(m.subject,m.body);if(!validEmail(m.recipient))throw Error();}catch{await rpc('finish',m.id,{attempt_id:m.attempt_id,status:'failed',error:'定时草稿内容无效，请重新预览'});return;}
  let content;try{content=await deliveryContent(m.body,()=>inlineAssets(m.id));}catch(error){
   console.error('Mail preparation failed',{id:m.id,stage:error.assetReadFailure?'inline_assets':'content_validation'});
   await rpc('finish',m.id,{attempt_id:m.attempt_id,status:'failed',error:(error.assetReadFailure?error.message:'正文或内嵌图片校验失败')+'，尚未提交发信服务器。'});return;
  }
  const gate=await rpc('begin_smtp',m.id,{attempt_id:m.attempt_id});
  if(!gate.allowed)return;
  let info;const transport=createTransport(smtpOptions(password));
  try{console.info('Mail SMTP submission started',{id:m.id});info=await transport.sendMail({from:{name:'Benjamin · Eurasiago',address:sender},replyTo:sender,to:m.recipient,subject:m.subject,...content,messageId:`<${m.id}@eurasiago.com>`});if(!info.accepted?.length)throw Object.assign(Error('Rejected'),{code:'EENVELOPE'});}
  catch(e){console.error('Mail SMTP submission failed',{id:m.id,code:e.code,responseCode:e.responseCode});const failed=['EAUTH','EENVELOPE','EDNS'].includes(e.code)||(e.responseCode>=400&&e.responseCode<600);await rpc('finish',m.id,{attempt_id:m.attempt_id,status:failed?'failed':'unknown',error:failed?'发信服务器拒绝或连接失败':'结果不确定，请核查飞书邮件，避免重复发送'});return;}
  finally{transport.close?.();}
  console.info('Mail SMTP accepted',{id:m.id});
  await rpc('finish',m.id,{attempt_id:m.attempt_id,status:'sent',message_id:info.messageId});
 };
}

