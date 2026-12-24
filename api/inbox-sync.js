import {send as enqueue} from '@vercel/queue';
import {makeInboxService} from '../server/inbox-service.js';
import {makeInboxReauth,mayReauthorize} from '../server/inbox-reauth.js';
import {makeService} from '../server/mail-service.js';
export const maxDuration=150;
const headers={'Cache-Control':'no-store'};
const json=(data,status=200)=>Response.json(data,{headers,status});
export async function GET(request){const token=(request.headers.get('authorization')||'').replace(/^Bearer /i,'');const service=makeInboxService({enqueue});try{if(process.env.FEISHU_SYNC_SECRET&&token===process.env.FEISHU_SYNC_SECRET)return json(await service.sync());const user=await makeService().authorize(token);const status=await service.status();const recovery=await makeInboxReauth({enqueue}).status().catch(()=>({backfill_pending:true,backfill_complete:false}));return json({...status,...recovery,can_reauthorize:mayReauthorize(user)});}catch(e){return json({error:e.message},400);}}
export async function POST(request){try{
 const user=await makeService().authorize((request.headers.get('authorization')||'').replace(/^Bearer /i,''));
 const action=new URL(request.url).searchParams.get('action');
 if(action==='reauth-start')return json(await makeInboxReauth({enqueue}).start(user));
 if(action==='reauth-poll'){const body=await request.json();return json(await makeInboxReauth({enqueue}).poll(user,body?.ticket));}
 if(action)return json({error:'不支持的收信操作'},400);
 const recovery=await makeInboxReauth({enqueue}).status().catch(()=>null);
 return json(await makeInboxService({enqueue}).sync({backfill:recovery?.backfill_pending===true}));
}catch(e){return json({error:e.message},400);}}
