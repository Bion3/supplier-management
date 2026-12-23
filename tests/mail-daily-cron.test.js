import test from 'node:test';
import assert from 'node:assert/strict';
import {createDailyHandler} from '../server/mail-daily.js';

const env={CRON_SECRET:'cron-token',MAIL_WORKER_SECRET:'worker-token'};
const request=token=>new Request('https://crm.eurasiago.com/api/mail-daily',{headers:{authorization:token}});

test('daily cron rejects missing authorization without database access',async()=>{
  const handler=createDailyHandler({env,fetcher:()=>{throw Error('unexpected fetch');}});
  assert.equal((await handler(request('Bearer wrong'))).status,401);
});

test('daily preparation never queues mail',async()=>{
 const handler=createDailyHandler({env,fetcher:async(url,options)=>{
   assert.ok(url.endsWith('/rpc/freight_marketing_daily'));
   assert.deepEqual(JSON.parse(options.body),{p_secret:'worker-token'});
   return Response.json(10);
 }});
 assert.deepEqual(await (await handler(request('Bearer cron-token'))).json(),{prepared:10,queued:0});
});
test('reject legacy scheduled results and oversized batches',async()=>{
 for(const result of [[{status:'scheduled'}],1001]){
   const handler=createDailyHandler({env,fetcher:async()=>Response.json(result)});
   assert.equal((await handler(request('Bearer cron-token'))).status,500);
 }
});
