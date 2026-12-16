import test from 'node:test';
import assert from 'node:assert/strict';
import {loadMailDirectory,loadSelectedMailDirectory,loadBatchedMailDirectory,searchMailCompanies} from '../src/mail-directory.js';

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

test('day shortcut calls only scoped RPC, keeps cursor output and never falls back to the directory',async()=>{
 const {loadNewCustomerDirectory}=await import('../src/mail-directory.js');
 const calls=[];
 const result=await loadNewCustomerDirectory('2026-12-08',async(path,options)=>{
  assert.equal(path,'rpc/freight_mail_new_customers_by_day');
  assert.equal(options.method,'POST');
  const {p_day,p_after}=JSON.parse(options.body);assert.equal(p_day,'2026-12-08');
  calls.push(p_after);
  return p_after?{scanned:1,next_after:null,companies:[{id:'z'}],contacts:[{id:'z1'}]}
   :{scanned:200,next_after:'m',companies:[{id:'a'}],contacts:[{id:'a1'}]};
 });
 assert.deepEqual(calls,['','m']);
 assert.deepEqual(result,{scanned:201,companies:[{id:'a'},{id:'z'}],contacts:[{id:'a1'},{id:'z1'}]});
 await assert.rejects(loadNewCustomerDirectory('2026-02-30',()=>assert.fail('must not query')),/有效/);
 let failures=0;
 await assert.rejects(loadNewCustomerDirectory('2026-12-08',async path=>{
  assert.equal(path,'rpc/freight_mail_new_customers_by_day');failures++;
  throw Object.assign(Error('not listed'),{code:'PGRST202'});
 }),/未读取全量客户/);
 assert.equal(failures,1);
 await assert.rejects(loadNewCustomerDirectory('2026-12-08',async()=>({scanned:200,next_after:'m',companies:[],contacts:[]})),/不完整/);
});

test('in-place CRM mail checks only selected company IDs and refuses full-directory fallback',async()=>{
 const {loadScopedCompanyMail,readInlineSelection,inlineSelectionKey}=await import('../src/mail-selected-scope.js');
 const nonce='3c149c85-6707-4ba2-80e9-801439f25b0a',now=Date.now();
 const store={getItem:key=>key===inlineSelectionKey(nonce)?JSON.stringify({userId:'same',companyIds:['co-1','co-1','co-2'],createdAt:now}):null};
 assert.deepEqual(readInlineSelection(nonce,store,'same',now),['co-1','co-2']);
 assert.equal(readInlineSelection(nonce,store,'other',now),null);
 assert.equal(readInlineSelection(nonce,store,'same',now+31*60000),null);
 const calls=[];
 const scope=await loadScopedCompanyMail(['co-1','co-2'],async(path,{body,method})=>{
  assert.equal(path,'rpc/freight_crm_selected_mail');assert.equal(method,'POST');
  const [id]=JSON.parse(body).p_company_ids;calls.push(id);
  return {companies:[{id}],contacts:[{id:id+'-e',company_id:id}],blocked:['blocked@example.test'],states:[{email:'old@example.test',non_test_sent:'2026-10-18',in_progress:true}]};
 },{batchSize:1});
 assert.deepEqual(calls,['co-1','co-2']);
 assert.deepEqual([...scope.blocked],['blocked@example.test']);assert.equal(scope.messages.length,2);
 await assert.rejects(loadScopedCompanyMail(['co-1'],async()=>{throw Object.assign(Error('not deployed'),{code:'PGRST202'});}),/未读取全量客户/);
 await assert.rejects(loadScopedCompanyMail(['co-1'],async()=>({companies:[{id:'out-of-scope'}],contacts:[],blocked:[],states:[]})),/不完整/);
});

test('compose company-name search reads bounded names only and prefers exact and prefix matches',async()=>{
 const rows=[{id:'other',company_name:'Interjumbo Service'},{id:'prefix',company_name:'Jumbo S.A.'},{id:'exact',company_name:'JUMBO'}];
 const signal=new AbortController().signal;
 const result=await searchMailCompanies('  jumbo ',async(path,opts)=>{
  assert.equal(opts.signal,signal);
  const url=new URL(path,'https://example.test/');
  assert.equal(url.pathname,'/freight_companies');
  assert.equal(url.searchParams.get('company_name'),'ilike.%jumbo%');
  assert.equal(url.searchParams.get('limit'),'16');
  assert.equal(url.searchParams.get('select'),'id,company_name,region');
  return rows;
 },{signal});
 assert.deepEqual(result.map(r=>r.id),['exact','prefix','other']);
});
test('compose search sends no request for a single character or wildcard',async()=>{
 const forbidden=async()=>assert.fail('must not issue an unbounded name query');
 assert.deepEqual(await searchMailCompanies('中',forbidden),[]);
 await assert.rejects(searchMailCompanies('JUM%',forbidden),/通配符/);
});

test('compose search preserves full company names without adding literal quotes or query fields',async()=>{
 const name='JUMBO S.A. (A&B), "进口部"';
 await searchMailCompanies(name,async path=>{
  const query=new URL(path,'https://example.test/').searchParams;
  assert.equal(query.get('company_name'),'ilike.%'+name+'%');
  assert.deepEqual([...query.keys()],['select','company_name','order','limit']);
  return [];
 });
});
