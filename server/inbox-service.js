import {collectNotices} from './inbox-notices.js';
import {createDecipheriv,createCipheriv,randomBytes,randomUUID} from 'node:crypto';
const db='https://hcorkkudgicarsmexnqf.supabase.co/rest/v1/rpc/freight_inbox_worker',apikey='sb_publishable_nB2eShVqNNkND-zOSHYSnQ_Pf2xtBgp';
export function decrypt(value,key){const b=Buffer.from(value,'base64');const d=createDecipheriv('aes-256-gcm',key,b.subarray(0,12));d.setAuthTag(b.subarray(-16));return Buffer.concat([d.update(b.subarray(12,-16)),d.final()]).toString();}
export function encrypt(value,key){const iv=randomBytes(12),c=createCipheriv('aes-256-gcm',key,iv);return Buffer.concat([iv,c.update(value),c.final(),c.getAuthTag()]).toString('base64');}
export function backupConfig(snapshot){const p=JSON.parse(snapshot),app=p.config.apps.find(a=>a.appId==='cli_aa47511c33f9dbc9'),key=Buffer.from(p.files['master.key'],'base64');if(!app||p.mailbox!=='benjamin@eurasiago.com')throw Error('飞书备份账号不匹配');const token=JSON.parse(decrypt(p.files[app.appId+'_'+app.users[0].userOpenId+'.enc'],key)),secret=decrypt(p.files['appsecret_'+app.appId+'.enc'],key);if(token.tokenType&&token.tokenType!=='Bearer')throw Error('当前授权需要额外的密钥绑定，请重新授权后台连接');return {key,app,token,secret};}
export function inboxRow(m){const ms=Number(m.internal_date);if(!m.message_id||!Number.isFinite(ms))throw Error('邮件时间或编号无效');return {id:m.message_id,thread_id:m.thread_id||'',from_email:m.head_from?.mail_address?.trim().toLowerCase()||'',from_name:m.head_from?.name||'',subject:m.subject||'',body_text:Buffer.from(m.body_plain_text||'','base64url').toString('utf8').slice(0,200000),received_at:new Date(ms).toISOString(),unread:(m.label_ids||[]).includes('UNREAD'),reply_refs:[m.in_reply_to,m.references].filter(Boolean).join(' '),attachments:(m.attachments||[]).map(a=>({id:a.id,filename:a.filename,is_inline:a.is_inline})),risk:m.security_level||{}};}
export class InboxAuthorizationError extends Error {}
export function makeInboxService({fetcher=fetch,snapshot=process.env.FEISHU_CLI_CREDENTIAL_BACKUP,secret=process.env.FEISHU_SYNC_SECRET,enqueue,pause=ms=>new Promise(resolve=>setTimeout(resolve,ms)),clock=Date.now}={}){
 async function rpc(action,lease,data={}){const r=await fetcher(db,{method:'POST',headers:{apikey,'Content-Type':'application/json'},body:JSON.stringify({p_secret:secret,p_action:action,p_lease:lease,p_data:data}),signal:AbortSignal.timeout(15000)});if(!r.ok)throw Error('收信数据库请求失败');return r.json();}
 async function next(backfill=false,fast=false){const delay=backfill&&fast?60:900;if(enqueue)await enqueue('freight-inbox',backfill?{backfill:true}:{}, {delaySeconds:delay,retentionSeconds:7*86400,idempotencyKey:(backfill?'inbox-backfill-':'inbox-')+Math.floor(Date.now()/(delay*1000))});}
 async function sync({backfill=false}={}){if(!snapshot||!secret)throw Error('飞书收信配置缺失');const lease=randomUUID(),state=await rpc('claim',lease);if(state.busy){await next(backfill,backfill);return {busy:true};}let count=0;
  try{const config=backupConfig(snapshot);let token=state.cipher?JSON.parse(decrypt(state.cipher,config.key)):config.token;
   if(!state.cipher)await rpc('token',lease,{cipher:encrypt(JSON.stringify(token),config.key)});
   async function refreshToken(){if(Date.now()>=token.refreshExpiresAt)throw new InboxAuthorizationError('飞书授权已过期，需要重新授权');const response=await fetcher('https://accounts.feishu.cn/oauth/v3/token',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({grant_type:'refresh_token',refresh_token:token.refreshToken,client_id:config.app.appId,client_secret:config.secret}),signal:AbortSignal.timeout(30000)});const d=await response.json();if(response.status===429||response.status>=500)throw Error('飞书授权刷新服务暂时不可用，稍后重试');if(!response.ok||d.error||d.code||!d.access_token)throw new InboxAuthorizationError('飞书授权刷新失败，需要检查或重新授权');token={...token,accessToken:d.access_token,refreshToken:d.refresh_token||token.refreshToken,expiresAt:Date.now()+(d.expires_in||7200)*1000,refreshExpiresAt:d.refresh_token_expires_in?Date.now()+d.refresh_token_expires_in*1000:token.refreshExpiresAt};await rpc('token',lease,{cipher:encrypt(JSON.stringify(token),config.key)});}
   if(!Number.isFinite(token.expiresAt)||Date.now()>=token.expiresAt-300000)await refreshToken();
   let authRetry=null,nextRequestAt=0,retryBudget=30000;
   const deadline=clock()+110000;
   async function mail(path,retry=true,rateAttempt=0,body=null){
    const pacing=Math.max(0,nextRequestAt-clock());
    if(clock()+pacing>=deadline)throw Error('本轮收信超时，将由后台继续重试');
    if(pacing)await pause(pacing);
    nextRequestAt=clock()+350;
    const r=await fetcher('https://open.feishu.cn/open-apis/mail/v1/user_mailboxes/me/'+path,{...(body?{method:'POST',body:JSON.stringify(body)}:{}),headers:{Authorization:'Bearer '+token.accessToken,...(body?{'Content-Type':'application/json'}:{})},signal:AbortSignal.timeout(Math.max(1,Math.min(20000,deadline-clock())))});
    const d=await r.json();
    if(!r.ok||d.code!==0){
     if(r.status===429||Number(d.code)===99991400){
      const after=Number(r.headers.get('retry-after'));
      const wait=Number.isFinite(after)&&after>0?Math.ceil(after*1000):1000*2**rateAttempt;
      if(rateAttempt<3&&wait<=15000&&wait<=retryBudget&&clock()+wait+1000<deadline){retryBudget-=wait;await pause(wait);return mail(path,retry,rateAttempt+1,body);}
      throw Error('飞书收信接口限流（代码 99991400），后台将稍后重试');
     }
     if([20005,20006,99991668,99991677].includes(Number(d.code))){if(!retry)throw new InboxAuthorizationError('飞书收信授权失效，需要重新授权');authRetry ||= refreshToken();await authRetry;return mail(path,false,rateAttempt,body);}
     throw Error('飞书收信请求失败（HTTP '+r.status+'，代码 '+(Number(d.code)||0)+'，接口 '+path.split('?')[0]+'）');
    }
    return d.data;
   }
   const profile=await mail('profile');if(profile.primary_email_address?.toLowerCase()!=='benjamin@eurasiago.com')throw new InboxAuthorizationError('授权邮箱不匹配，需要重新授权');
   const q=new URLSearchParams({page_size:'20',folder_id:'INBOX'});if(state.page_token)q.set('page_token',state.page_token);const list=await mail('messages?'+q);
   if(typeof list.has_more!=='boolean'||!Array.isArray(list.items)||(list.has_more&&(!list.page_token||list.page_token===state.page_token)))throw Error('飞书收信分页不完整，将保留原游标重试');
   const head=state.page_token?await mail('messages?page_size=20&folder_id=INBOX'):list;
   const ids=[...new Set([...(head.items||[]),...(list.items||[])].map(id=>typeof id==='string'?id:id.message_id))];
   async function saveRows(rows){
    for(let i=0;i<rows.length;i+=5)await rpc('upsert',lease,{messages:rows.slice(i,i+5)});
   }
   // Official Feishu batch_get returns up to 20 requested message details.
   // Commit each five rows before moving to the next chunk. Do not advance the
   // page cursor when a requested message is missing or a chunk fails.
   for(let offset=0;offset<ids.length;offset+=20){
    const chunk=ids.slice(offset,offset+20),byId=new Map();
    try{
     const data=await mail('messages/batch_get',true,0,{message_ids:chunk,format:'plain_text_full'});
     if(Array.isArray(data.messages))for(const message of data.messages)if(chunk.includes(message?.message_id))byId.set(message.message_id,message);
    }catch(error){
     if(error instanceof InboxAuthorizationError||!/HTTP (400|403|404|405)，代码/.test(error.message))throw error;
     // Existing tenants may not support batch_get. Fall back to supported
     // single-item reads rather than skipping messages or retrying a rate limit.
    }
    const rows=[];
    for(const id of chunk){
     const detail=byId.get(id)|| (await mail('messages/'+encodeURIComponent(id)+'?format=plain_text_full')).message;
     if(detail?.message_id!==id)throw Error('飞书返回邮件编号不匹配，保留游标重试');
     rows.push(inboxRow(detail));if(rows.length===5){await saveRows(rows);count+=rows.length;rows.length=0;}
    }
    if(rows.length){await saveRows(rows);count+=rows.length;}
   }
   let noticeError=null;
   if(!backfill){
    try{
     const result=await collectNotices({mail,seen:new Set(ids),remaining:()=>deadline-clock(),
      save:messages=>saveRows(messages.map(inboxRow))});
     console.info('inbox_notice_scan',result);
     count+=result.notices;
    }catch(error){
     if(error instanceof InboxAuthorizationError)throw error;
     console.warn('inbox_notice_scan_incomplete');
     noticeError='退信补查未完成，收件箱已保存，后台将重试';
    }
   }
   await rpc('finish',lease,{...(noticeError?{error:noticeError}:{}),page_token:list.has_more?list.page_token:null,cycle:list.has_more?state.cycle:state.cycle+1});await next(backfill&&!!list.has_more,backfill&&!!list.has_more);return {...(noticeError?{error:noticeError}:{}),synced:count,has_more:!!list.has_more};
  }catch(e){await rpc('finish',lease,{error:e.message}).catch(()=>{});if(!(e instanceof InboxAuthorizationError))await next(backfill).catch(()=>{});throw e;}
 }
 return {sync,status:()=>rpc('status',null)};
}
