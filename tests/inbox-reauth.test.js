import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {encrypt,decrypt} from '../server/inbox-service.js';
import {makeInboxReauth,mayReauthorize,mailbox} from '../server/inbox-reauth.js';
const user={id:'owner-1',email:mailbox};
function fixture({wrongMailbox=false,untrustedUrl=false,pending=false,busy=false,missingScope=false,missingRefresh=false,queueFailure=false}={}){
 const key=randomBytes(32),old={tokenType:'Bearer',accessToken:'old',refreshToken:'old-refresh',expiresAt:0};
 const snapshot=JSON.stringify({mailbox,config:{apps:[{appId:'cli_aa47511c33f9dbc9',users:[{userOpenId:'u'}]}]},files:{'master.key':key.toString('base64'),'cli_aa47511c33f9dbc9_u.enc':encrypt(JSON.stringify(old),key),'appsecret_cli_aa47511c33f9dbc9.enc':encrypt('secret-fixture',key)}});
 const calls=[];let saved,queued=0,now=Date.now();const fetcher=async(url,opts)=>{
  calls.push(url);
  if(url.endsWith('freight_inbox_reauth')){let p=JSON.parse(opts.body);calls.push(p.p_action);if(p.p_action==='claim')return Response.json({busy});if(p.p_action==='replace'){saved=JSON.parse(decrypt(p.p_data.cipher,key));return Response.json({saved:true});}return Response.json({released:true});}
  if(url.includes('device_authorization')){assert.equal(opts.headers.Authorization,'Basic '+Buffer.from('cli_aa47511c33f9dbc9:secret-fixture').toString('base64'));assert.match(opts.body.get('scope'),/offline_access/);assert.doesNotMatch(opts.body.get('scope'),/:send|:write|:modify/);return Response.json({device_code:'secret-device',user_code:'USER-CODE',verification_uri:untrustedUrl?'https://evil.test/':'https://accounts.feishu.cn/oauth/v1/device/verify',expires_in:240,interval:5});}
  if(url.includes('/oauth/v3/token')){assert.equal(opts.body.get('device_code'),'secret-device');return pending?Response.json({error:'authorization_pending'},{status:400}):Response.json({access_token:'new',...(missingRefresh?{}:{refresh_token:'new-refresh'}),token_type:'Bearer',expires_in:7200,refresh_token_expires_in:604800});}
  assert.equal(opts.headers.Authorization,'Bearer new');
  if(url.endsWith('profile'))return Response.json({code:0,data:{primary_email_address:wrongMailbox?'other@example.com':mailbox}});
  if(url.includes('messages?'))return Response.json({code:0,data:{items:['mail-1']}});
  if(missingScope)return Response.json({code:99991672},{status:403});
  return Response.json({code:0,data:{message:{message_id:'mail-1'}}});
 };
 const service=makeInboxReauth({snapshot,secret:'fixture',fetcher,clock:()=>now,enqueue:async()=>{if(queueFailure)throw Error('queue off');queued++;}});
 return {service,calls,get saved(){return saved},get queued(){return queued},advance(){now+=241000}};
}
test('only the mailbox owner can initiate or redeem and device code is encrypted',async()=>{const f=fixture();assert.equal(mayReauthorize({id:'other',email:'other@example.com'}),false);await assert.rejects(f.service.start({id:'other',email:'other@example.com'}),/本人/);assert.equal(f.calls.length,0);const a=await f.service.start(user);assert.ok(!JSON.stringify(a).includes('secret-device'));await assert.rejects(f.service.poll({...user,id:'other'},a.ticket),/失效/);assert.equal(f.saved,undefined);});
test('pending, busy, wrong mailbox, missing body scope and missing refresh never replace',async()=>{for(const opt of [{pending:true},{busy:true},{wrongMailbox:true},{missingScope:true},{missingRefresh:true}]){const f=fixture(opt),a=await f.service.start(user);if(opt.pending||opt.busy)assert.equal((await f.service.poll(user,a.ticket)).pending,true);else await assert.rejects(f.service.poll(user,a.ticket),/授权|权限/);assert.equal(f.saved,undefined);assert.equal(f.queued,0);if(!opt.busy)assert.ok(f.calls.includes('release'));}});
test('verified grant is saved before queue and no access token is returned',async()=>{const f=fixture(),a=await f.service.start(user);const r=await f.service.poll(user,a.ticket);assert.deepEqual(r,{authorized:true,queued:true,backfill_pending:true});assert.equal(f.saved.refreshToken,'new-refresh');assert.equal(f.queued,1);assert.ok(!JSON.stringify(r).includes('new-refresh'));assert.ok(!f.calls.includes('release'));});
test('queue failure after commit is recoverable without losing grant',async()=>{const f=fixture({queueFailure:true}),a=await f.service.start(user);const r=await f.service.poll(user,a.ticket);assert.equal(r.authorized,true);assert.equal(r.queued,false);assert.equal(f.saved.accessToken,'new');});
test('tampered and expired tickets are rejected and external provider link fails closed',async()=>{const f=fixture(),a=await f.service.start(user);await assert.rejects(f.service.poll(user,'x'+a.ticket),/无效/);f.advance();await assert.rejects(f.service.poll(user,a.ticket),/失效/);const g=fixture({untrustedUrl:true});await assert.rejects(g.service.start(user),/网址/);});
import {readFileSync} from 'node:fs';
test('replacement is atomic under a lease and does not mark an authorization as a successful sync',()=>{const sql=readFileSync(new URL('../supabase/migrations/20261224140000_inbox_reauthorization.sql',import.meta.url),'utf8');assert.match(sql,/select \* into c[\s\S]*for update/);assert.match(sql,/c\.lease is distinct from p_lease/);const replacement=sql.match(/update freight_private\.mail_connection set cipher=[^;]+/)[0];assert.match(replacement,/page_token=null/);assert.match(replacement,/backfill_target_cycle=cycle\+1/);assert.doesNotMatch(replacement,/last_sync\s*=/);});
test('automatic marketing requires fresh inbox and a completed backfill at dispatch and final state transition',()=>{const sql=readFileSync(new URL('../supabase/migrations/20261224150000_marketing_inbox_safety.sql',import.meta.url),'utf8');assert.match(sql,/c\.error is null and c\.last_sync>now\(\)-interval '30 minutes'/);assert.match(sql,/c\.cycle>=c\.backfill_target_cycle/);assert.equal((sql.match(/if not mail_private\.inbox_marketing_ready\(\)/g)||[]).length,2);assert.match(sql,/if not found then return new/);});
