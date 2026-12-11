import test from 'node:test';
import assert from 'node:assert/strict';
import {readTaskHeaders,mailTaskBatches,taskMatch} from '../src/mail-task-model.js';
import {createDraftSavePlan} from '../src/mail-draft-save.js';

test('history starts with 100 metadata rows, then paginates without waiting on directory',async()=>{
 const calls=[],observed=[];
 const rows=Array.from({length:206},(_,i)=>({id:String(i)}));
 const result=await readTaskHeaders('freight_mail_messages?status=eq.draft','id,status',async path=>{
  const u=new URL('https://test.example/'+path);
  const limit=+u.searchParams.get('limit'),offset=+u.searchParams.get('offset');
  calls.push([limit,offset]);return rows.slice(offset,offset+limit);
 },{onFirst:first=>observed.push(first.length,calls.length)});
 assert.deepEqual(calls,[[100,0],[1000,100]]);
 assert.deepEqual(observed,[100,1]);assert.deepEqual(result,rows);
});
test('failure is not a successful empty history',async()=>{
 await assert.rejects(readTaskHeaders('table','id',async()=>{throw Error('database unavailable')}),/unavailable/);
});
test('accepted, failed, uncertain and bounce states do not overlap',()=>{
 assert.equal(taskMatch({status:'sent',delivery_status:'bounce_dns'},'sent'),false);
 assert.equal(taskMatch({status:'unknown'},'issues'),true);
 assert.equal(taskMatch({status:'unknown'},'failed'),false);
 assert.equal(taskMatch({status:'scheduled'},'sent'),false);
});
test('batch uses shared draft ID and does not merge legacy rows without the verified cohort',()=>{
 const draft=createDraftSavePlan([{recipient:'a@example.test'},{recipient:'b@example.test'}],'owner');
 assert.ok(draft[0].draft_batch_id);
 assert.equal(draft[0].draft_batch_id,draft[1].draft_batch_id);
 assert.notEqual(draft[0].id,draft[1].id);
 const legacy=Array.from({length:868},(_,i)=>({id:String(i),owner_id:'owner',purpose:'开发客户',created_at:i?'2026-12-11T07:02:00Z':'2026-12-11T06:59:40.004789Z',recipient:i+'@example.test',status:i<641?'draft':i<668?'failed':'unknown'}));
 assert.equal(mailTaskBatches(legacy.slice(0,867)).length,0);
 assert.deepEqual(mailTaskBatches(legacy)[0].counts,{draft:641,queue:0,sent:0,failed:27,unknown:200,bounce:0});
});
