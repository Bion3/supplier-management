// Device authorization uses the official Lark CLI's device flow protocol.
// Keep device codes, refresh tokens and client credentials server-side/encrypted.
import { randomUUID } from 'node:crypto';
import { backupConfig, encrypt, decrypt } from './inbox-service.js';
export const mailbox='benjamin@eurasiago.com';
const api='https://open.feishu.cn/open-apis/mail/v1/user_mailboxes/me/';
const scopes='offline_access mail:user_mailbox:readonly mail:user_mailbox.message:readonly mail:user_mailbox.message.address:read mail:user_mailbox.message.subject:read mail:user_mailbox.message.body:read';
const url='https://hcorkkudgicarsmexnqf.supabase.co/rest/v1/rpc/';
const apikey='sb_publishable_nB2eShVqNNkND-zOSHYSnQ_Pf2xtBgp';
export function mayReauthorize(user){return !!user?.id && user.email?.toLowerCase()===mailbox;}
function verifyURL(value){const u=new URL(value);if(u.protocol!=='https:'||u.hostname!=='accounts.feishu.cn'||u.port||u.username||u.password)throw Error('飞书返回了无法验证的授权网址');return u.toString();}
function safeDuration(n,min,max,fallback){n=Number(n);return Number.isFinite(n)&&n>=min&&n<=max?n:fallback;}
export function makeInboxReauth({fetcher=fetch,snapshot=process.env.FEISHU_CLI_CREDENTIAL_BACKUP,secret=process.env.FEISHU_SYNC_SECRET,enqueue,clock=Date.now}={}){
 const config=()=>{if(!snapshot||!secret)throw Error('飞书收信配置缺失');return backupConfig(snapshot);};
 function owner(user){if(!mayReauthorize(user))throw Error('只有收信邮箱本人可重新授权');}
 async function post(path,data,headers={'Content-Type':'application/json'}){const r=await fetcher(path,{method:'POST',headers,body:headers['Content-Type']==='application/x-www-form-urlencoded'?new URLSearchParams(data):JSON.stringify(data),signal:AbortSignal.timeout(20000),redirect:'error'});return {r,d:await r.json().catch(()=>null)};}
 async function rpc(name,action,lease,data={}){if(!secret)throw Error('飞书收信配置缺失');const {r,d}=await post(url+name,{p_secret:secret,p_action:action,p_lease:lease,p_data:data},{apikey,'Content-Type':'application/json'});if(!r.ok||!d)throw Error('收信授权数据库请求失败');return d;}
 const state=(a,l,d)=>rpc('freight_inbox_reauth',a,l,d);
 async function start(user){
  owner(user);const c=config();
  const {r,d}=await post('https://accounts.feishu.cn/oauth/v1/device_authorization',{client_id:c.app.appId,scope:scopes},{'Content-Type':'application/x-www-form-urlencoded',Authorization:'Basic '+Buffer.from(c.app.appId+':'+c.secret).toString('base64')});
  if(!r.ok||d?.error||typeof d?.device_code!=='string'||!d.device_code||!d.verification_uri)throw Error('飞书未建立授权，请检查应用的邮箱读取权限');
  const verification_url=verifyURL(d.verification_uri_complete||d.verification_uri),expires=clock()+safeDuration(d.expires_in,1,1800,240)*1000,interval=safeDuration(d.interval,1,60,5);
  const ticket=encrypt(JSON.stringify({kind:'inbox-device',uid:user.id,appId:c.app.appId,device:d.device_code,expires,interval}),c.key);
  return {verification_url,user_code:typeof d.user_code==='string'?d.user_code:'',ticket,expires_at:expires,interval};
 }
 async function poll(user,ticket){
  owner(user);const c=config();let flow;try{if(typeof ticket!=='string'||ticket.length>16384)throw 0;flow=JSON.parse(decrypt(ticket,c.key));}catch{throw Error('授权会话无效，请重新开始');}
  if(flow.kind!=='inbox-device'||flow.uid!==user.id||flow.appId!==c.app.appId||typeof flow.device!=='string'||!Number.isFinite(flow.expires)||clock()>=flow.expires)throw Error('授权会话已失效，请重新开始');
  const lease=randomUUID(),claim=await state('claim',lease);
  if(claim.busy)return {pending:true,interval:Math.max(5,flow.interval||5)};
  let committed=false;
  try{
   const {r,d}=await post('https://accounts.feishu.cn/oauth/v3/token',{grant_type:'urn:ietf:params:oauth:grant-type:device_code',device_code:flow.device,client_id:c.app.appId,client_secret:c.secret},{'Content-Type':'application/x-www-form-urlencoded'});
   if(d?.error==='authorization_pending'||d?.error==='slow_down')return {pending:true,interval:Math.min(60,(flow.interval||5)+(d.error==='slow_down'?5:0))};
   if(!r.ok||d?.error||d?.code||typeof d?.access_token!=='string'||!d.access_token||typeof d.refresh_token!=='string'||!d.refresh_token||String(d.token_type||'Bearer').toLowerCase()!=='bearer')throw Error('飞书未发放可续期的收信授权，请重新开始');
   const request=async path=>{const response=await fetcher(api+path,{headers:{Authorization:'Bearer '+d.access_token},signal:AbortSignal.timeout(20000),redirect:'error'});const data=await response.json().catch(()=>null);if(!response.ok||data?.code!==0||!data.data)throw Error('授权未通过飞书收信权限验证');return data.data;};
   if((await request('profile')).primary_email_address?.toLowerCase()!==mailbox)throw Error('飞书授权邮箱不匹配，请使用 '+mailbox);
   const list=await request('messages?page_size=1&folder_id=INBOX');
   const first=(list.items||[])[0],id=typeof first==='string'?first:first?.message_id;
   if(id)await request('messages/'+encodeURIComponent(id)+'?format=plain_text_full');
   const token={tokenType:'Bearer',accessToken:d.access_token,refreshToken:d.refresh_token,expiresAt:clock()+safeDuration(d.expires_in,1,86400,7200)*1000,refreshExpiresAt:clock()+safeDuration(d.refresh_token_expires_in,1,31536000,604800)*1000};
   const receipt=await state('replace',lease,{cipher:encrypt(JSON.stringify(token),c.key)});
   if(!receipt.saved)throw Error('新授权未保存，请重试');
   committed=true;
   // A fresh full traversal is required; never treat grant issuance as inbox recovery.
   let queued=false;try{if(enqueue){await enqueue('freight-inbox',{backfill:true}, {idempotencyKey:'inbox-reauth-'+lease,retentionSeconds:7*86400});queued=true;}}catch{}
   return {authorized:true,queued,backfill_pending:true};
  }finally{if(!committed)await state('release',lease).catch(()=>{});}
 }
 async function status(){return state('status',null);}
 return {start,poll,status};
}
