import test from 'node:test';
import assert from 'node:assert/strict';
import {makeWorker} from '../server/mail-worker.js';

const id='12345678-1234-1234-1234-000000000001';
const asset='a'.repeat(64);
const rich='EURASIAGO_RICH_V1:'+JSON.stringify([{tag:'img',asset,width:300,alt:'test'}]);

for(const scenario of ['plain','inline','missing','stale','writeback']){
 test('queue attempt: '+scenario,async()=>{
  const row={id,attempt_id:'current',subject:'Internal test',body:['inline','missing'].includes(scenario)?rich:'Hello',recipient:'internal@example.test',scheduled_at:'2020-01-01'};
  let sends=0,terminal,claimed=false;
  async function fetcher(url,options){
   const {p_action:action,p_result:result}=JSON.parse(options.body);
   if(url.endsWith('_inline_assets'))return Response.json(scenario==='missing'?[]:[{id:asset,mime:'image/jpeg',data:'/9j/'}]);
   if(action==='get')return Response.json(claimed?{}:{row});
   if(action==='claim'){claimed=true;assert.equal(result.protocol,'2');return Response.json({row});}
   assert.equal(result.attempt_id,'current');
   if(action==='begin_smtp')return Response.json({allowed:scenario!=='stale'});
   assert.equal(action,'finish');
   if(scenario==='writeback')throw Error('writeback unavailable');
   terminal=result.status;
   return Response.json({finished:true});
  }
  const worker=makeWorker({secret:'fixture',password:'fixture',fetcher,createTransport:()=>({
   async sendMail(mail){sends++;if(scenario==='inline')assert.equal(mail.attachments.length,1);return {accepted:[row.recipient],messageId:id};}
  })});
  if(scenario==='writeback')await assert.rejects(worker({id}),/writeback/);
  else await worker({id});
  await worker({id});
  assert.equal(sends,['stale','missing'].includes(scenario)?0:1);
  assert.equal(terminal,scenario==='missing'?'failed':['plain','inline'].includes(scenario)?'sent':undefined);
 });
}
