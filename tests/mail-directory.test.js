import test from 'node:test';
import assert from 'node:assert/strict';
import {loadMailDirectory,loadSelectedMailDirectory,loadBatchedMailDirectory} from '../src/mail-directory.js';

test('timeout retries the same cursor with a smaller page without dropping recipients',async()=>{
 const calls=[],records=Array.from({length:7},(_,i)=>({id:String(i+1).padStart(2,'0')}));
 const result=await loadMailDirectory('contacts',async(url,options)=>{
  const {p_after,p_limit}=JSON.parse(options.body);calls.push([p_after,p_limit]);
  if(calls.length===2)throw Error('canceling statement due to statement timeout');
  return records.filter(row=>row.id>p_after).slice(0,p_limit);
 },{pageSize:4,minPageSize:2});
 assert.deepEqual(calls,[['',4],['04',4],['04',2],['06',2]]);
 assert.deepEqual(result,records);
});

test('non-timeout errors surface without retrying',async()=>{
 let count=0;
 await assert.rejects(loadMailDirectory('companies',async()=>{count++;throw Error('permission denied');}),/permission denied/);
 assert.equal(count,1);
});

test('handoff reads only unique selected companies and passes cancellation to both queries',async()=>{
 const calls=[],signal=new AbortController().signal;
 const req=async(url,options)=>{
  assert.equal(options.signal,signal);
  const [table,query]=url.split('?'),p=new URLSearchParams(query);
  calls.push({table,p});
  const field=table==='freight_companies'?'id':'company_id';
  assert.equal(p.get(field),'in.("c:1","c-2")');
  if(field==='company_id')assert.equal(p.get('channel'),'eq.邮箱');
  if(p.get('offset')!=='0')return [];
  return field==='id'?[{id:'c:1',company_name:'One'}]:[{id:'e1',company_id:'c:1',value:'one@example.com'}];
 };
 const result=await loadSelectedMailDirectory(['c:1','c-2','c:1'],req,{signal,pageSize:1});
 assert.deepEqual(result,{companies:[{id:'c:1',company_name:'One'}],contacts:[{id:'e1',company_id:'c:1',value:'one@example.com'}]});
 assert.equal(calls.length,4);
});

test('handoff rejects filter syntax and canceled reads without querying the directory',async()=>{
 const req=()=>assert.fail('unexpected query');
 await assert.rejects(loadSelectedMailDirectory(['id),or=(id.neq.x'],req),/客户编号无效/);
 const controller=new AbortController();controller.abort();
 await assert.rejects(loadSelectedMailDirectory(['valid'],req,{signal:controller.signal}),{name:'AbortError'});
});

test('batched directory preserves ordered continuation beyond PostgREST row limit',async()=>{
 const rows=Array.from({length:4300},(_,i)=>({id:String(i+1).padStart(5,'0')}));
 const calls=[],progress=[];
 const loaded=await loadBatchedMailDirectory('contacts',async(path,options)=>{
  assert.equal(path,'rpc/freight_mail_directory_batch');
  const {p_kind,p_after,p_pages}=JSON.parse(options.body);calls.push(p_after);assert.equal(p_kind,'contacts');
  const part=rows.filter(x=>x.id>p_after).slice(0,p_pages*1000);
  return {rows:part,done:part.length<p_pages*1000};
 },{onProgress:n=>progress.push(n)});
 assert.deepEqual(calls,['','04000']);
 assert.deepEqual(progress,[4000,4300]);assert.deepEqual(loaded,rows);
});
test('batched directory shrinks on timeout and only falls back for a missing RPC',async()=>{
 const calls=[];const rows=await loadBatchedMailDirectory('companies',async(path,{body})=>{
  const input=JSON.parse(body);calls.push([path,input.p_after,input.p_pages]);
  if(calls.length===1)throw Error('canceling statement due to statement timeout');
  if(calls.length===2)return {rows:[{id:'a'}],done:false};
  if(calls.length===3)throw Object.assign(Error('not in schema cache'),{code:'PGRST202'});
  return [{id:'b'}];
 });
 assert.deepEqual(calls,[['rpc/freight_mail_directory_batch','',4],['rpc/freight_mail_directory_batch','',2],['rpc/freight_mail_directory_batch','a',2],['rpc/freight_mail_companies_after','a',undefined]]);
 assert.deepEqual(rows,[{id:'a'},{id:'b'}]);
 await assert.rejects(loadBatchedMailDirectory('contacts',async()=>{throw Object.assign(Error('no access'),{code:'42501'});}),/no access/);
});

test('new company lookup reads only IDs within one Beijing calendar day, with keyset paging',async()=>{
 const {loadNewCompanyIds}=await import('../src/mail-directory.js');
 const cursors=[];
 const result=await loadNewCompanyIds('2026-12-08',async(path,options)=>{
  const [table,query]=path.split('?'),p=new URLSearchParams(query);
  assert.equal(table,'freight_companies');
  assert.equal(p.get('select'),'id');
  assert.equal(p.get('order'),'id.asc');
  assert.deepEqual(p.getAll('created_at'),['gte.2026-12-07T16:00:00.000Z','lt.2026-12-08T16:00:00.000Z']);
  assert.equal(options.method,undefined);
  cursors.push(p.get('id'));
  return p.has('id')?[{id:'c'}]:[{id:'a'},{id:'b'}];
 },{pageSize:2});
 assert.deepEqual(result,['a','b','c']);
 assert.deepEqual(cursors,[null,'gt.b']);
 await assert.rejects(loadNewCompanyIds('2026-02-30',()=>assert.fail('must not query')),/有效/);
 await assert.rejects(loadNewCompanyIds('2026-12-08',async()=>[{id:'a'}],{pageSize:1}),/不完整/);
});
