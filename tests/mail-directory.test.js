import test from 'node:test';
import assert from 'node:assert/strict';
import {loadMailDirectory,loadSelectedMailDirectory} from '../src/mail-directory.js';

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
