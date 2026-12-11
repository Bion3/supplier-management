import test from 'node:test';
import assert from 'node:assert/strict';
import {createDraftSavePlan,persistDraftBatches} from '../src/mail-draft-save.js';

const makePlan=count=>createDraftSavePlan(Array.from({length:count},(_,i)=>({
 company_id:'c',contact_id:'k'+i,recipient:'test'+i+'@example.com',purpose:'开发客户',
 subject:'Subject '+i,body:'Body '+i,status:'scheduled'
})), 'owner', (()=>{let i=0;return ()=>String(++i);})());

function restStub({dropResponseAt,failBeforeAt,changeAfter}={}){
 const db=new Map(),writes=[];
 let reads=0;
 async function request(path,options){
  assert.match(path,/^freight_mail_messages\?/);
  if(options?.method==='POST'){
   assert.match(options.headers.Prefer,/resolution=ignore-duplicates/);
   const rows=JSON.parse(options.body);
   writes.push(rows);
   if(writes.length===failBeforeAt)throw Error('db unavailable');
   assert.ok(rows.every(row=>row.status==='draft'&&row.owner_id==='owner'));
   const fresh=rows.filter(row=>!db.has(row.id));
   for(const row of fresh)db.set(row.id,{...row,created_at:'2026-12-11T00:00:00Z'});
   if(writes.length===dropResponseAt)throw Error('connection lost');
   changeAfter?.();
   return fresh.map(({id,status})=>({id,status})).reverse();
  }
  reads++;
  const ids=path.match(/id=in\.\(([^)]+)\)/)[1].split(',');
  return ids.map(id=>db.get(id)).filter(Boolean);
 }
 return {request,db,writes,get reads(){return reads;}};
}

test('868 personalized drafts use 18 writes and retain order and body without sending',async()=>{
 const api=restStub(),plan=makePlan(868),saved=[],progress=[];
 await persistDraftBatches({plan,saved,request:api.request,onBatch:(_rows,count)=>progress.push(count)});
 assert.deepEqual(api.writes.map(part=>part.length),[...Array(17).fill(50),18]);
 assert.equal(api.reads,0);
 assert.equal(api.db.size,868);
 assert.deepEqual(saved.map(row=>[row.id,row.body]),plan.map(row=>[row.id,row.body]));
 assert.equal(progress.at(-1),868);
});

test('lost reply or failed write resumes the same preview, without new IDs or duplicates',async()=>{
 for(const behavior of [{dropResponseAt:2},{failBeforeAt:2}]){
  const api=restStub(behavior),plan=makePlan(120),saved=[];
  const args={plan,saved,request:api.request};
  await assert.rejects(persistDraftBatches(args));
  assert.equal(saved.length,50);
  await persistDraftBatches(args);
  assert.equal(saved.length,120);
  assert.equal(api.db.size,120);
  assert.deepEqual(api.writes[1],api.writes[2]);
  assert.equal(api.reads,behavior.dropResponseAt?1:0);
 }
});

test('account change stops subsequent requests and progress updates',async()=>{
 let active=true;
 const api=restStub({changeAfter:()=>{active=false;}}),saved=[];
 await assert.rejects(persistDraftBatches({plan:makePlan(99),saved,request:api.request,active:()=>active}),/账号已变化/);
 assert.equal(api.writes.length,1);
 assert.equal(saved.length,0);
});

test('retry does not overwrite an existing draft that was already submitted elsewhere',async()=>{
 const api=restStub({dropResponseAt:1}),saved=[];
 const args={plan:makePlan(1),saved,request:api.request};
 await assert.rejects(persistDraftBatches(args));
 api.db.get('1').status='scheduled';
 await assert.rejects(persistDraftBatches(args),/不是草稿/);
 assert.equal(api.db.get('1').status,'scheduled');
});
