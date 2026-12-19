import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {supplierPurposes,supplierMailURL,supplierMailReason,buildSupplierMessage,parseSupplierIds,supplierScopeKey,readSupplierScope,planSupplierRecipients,loadSupplierScope} from '../src/supplier-mail.js';
import {supplierReferenceTemplates} from '../src/supplier-mail-templates.js';
import {templatePool} from '../src/mail-templates.js';
import {createDraftSavePlan} from '../src/mail-draft-save.js';
import {draftSendPlan} from '../src/mail-drafts.js';
import {makeService} from '../server/mail-service.js';

const id='12345678-1234-1234-1234-123456789012';
const supplier={id,company_name:'Example Logistics',contact_name:'Pat',status:'active',email:'Ops@Example.test'};
test('supplier compose link only carries supplier ID; no address, redirect or credentials',()=>{
 assert.equal(supplierMailURL(id),'/mail.html?supplier='+id);
 assert.equal(supplierMailURL('https://example.test'),null);
 const source=readFileSync(new URL('../src/app.js',import.meta.url),'utf8');
 assert.match(source,/link.href=mailURL/);
 assert.match(source,/validEmail\(s.email\)&&s.status!==.暂停合作/);
});
test('four separate supplier purposes cover eight templates in both languages',()=>{
 assert.equal(new Set(supplierReferenceTemplates.map(t=>t.id)).size,16);
 for(const p of supplierPurposes)for(const lang of ['zh','en']){
  const pool=templatePool([],p,lang);
  assert.ok(pool.length);
  assert.ok(pool.every(t=>t.purpose===p&&t.language===lang));
  assert.ok(pool.every(t=>!/eurasiago\.com|Benjamin/.test(t.body)));
 }
 assert.ok(templatePool([],'开发客户').every(t=>!t.id.startsWith('reference-supplier')));
});
test('composer rejects unfilled template fields, mismatched/disabled supplier and customer purpose',()=>{
 const t=supplierReferenceTemplates.find(t=>t.id==='reference-supplier-rail-en');
 assert.throws(()=>buildSupplierMessage(supplier,t.purpose,t.subject,t.body,'','en'),/标出/);
 assert.match(supplierMailReason(supplier,'other@example.test'),/更改/);
 assert.match(supplierMailReason({...supplier,status:'blacklisted'}),/暂停/);
 assert.match(supplierMailReason({...supplier,email:''}),/邮箱/);
 assert.throws(()=>buildSupplierMessage(supplier,'开发客户','Quote','Details','','en'),/用途/);
});
test('preview personalises recipient, keeps signature singular and saves a supplier-only draft',()=>{
 const m=buildSupplierMessage(supplier,'供应商询价','Quote for {{company}}','Hello {{name}}, please quote Xi’an to Warsaw.','Eurasiago','en');
 assert.equal(m.subject,'Quote for Example Logistics');
 assert.equal(m.recipient,'ops@example.test');
 assert.match(m.body,/Hello Pat/);
 assert.equal(m.body.match(/Eurasiago/g).length,1);
 const [draft]=createDraftSavePlan([m],'test-user',()=>id);
 assert.deepEqual([draft.supplier_id,draft.company_id,draft.contact_id,draft.status],[id,null,null,'draft']);
 assert.equal(draftSendPlan([draft],[]).eligible.length,0);
});
test('server queues a supplier-only batch, never direct SMTP or a batch mixed with customers',async()=>{
 let prepared=0;
 const id2='12345678-1234-1234-1234-123456789013';
 const draft={id,supplier_id:id,purpose:'供应商询价',subject:'Rail quote',body:'Please quote the route.',recipient:'ops@example.test',status:'draft'};
 const second={...draft,id:id2,recipient:'next@example.test'};
 const make=(rows=[draft])=>makeService({password:'fixture',workerSecret:'fixture',createTransport:()=>assert.fail('SMTP must not run'),fetcher:async (url,opts)=>{
  const path=new URL(url).pathname.split('/').at(-1);
  if(path==='user')return Response.json({id:'person'});
  if(path==='freight_mail_access')return Response.json([{user_id:'person'}]);
  if(path==='freight_mail_messages')return Response.json(rows);
  assert.equal(path,'freight_supplier_mail_prepare_batch');
  prepared++;return Response.json(JSON.parse(opts.body).p_ids.map(id=>({id,status:'scheduled'})));
 }});
 assert.equal((await make().prepareBatch([id],new Date().toISOString(),'test'))[0].status,'scheduled');
 assert.equal((await make([draft,second]).prepareBatch([id,id2],new Date().toISOString(),'test')).length,2);
 await assert.rejects(make().send(id,'test'),/后台队列/);
 await assert.rejects(make([draft,{...second,supplier_id:null,purpose:'维护客户'}]).prepareBatch([id,id2],new Date().toISOString(),'test'),/混合提交/);
 await assert.rejects(make([{...draft,body:'[Fill in: route]'}]).prepareBatch([id],new Date().toISOString(),'test'),/标出/);
 assert.equal(prepared,2);
});

test('selected suppliers are bounded, expire and stay tied to the same user',async()=>{
 const key=supplierScopeKey(id),now=1800000,userId='fixture';
 const storage=new Map([[key,JSON.stringify({ids:[id,id],createdAt:now,userId})]]);
 const adapter={getItem:k=>storage.get(k)};
 assert.deepEqual(readSupplierScope(id,adapter,userId,now),[id]);
 assert.equal(readSupplierScope(id,adapter,'different',now),null);
 assert.equal(readSupplierScope(id,adapter,userId,now+1800001),null);
 assert.throws(()=>parseSupplierIds(Array.from({length:31},(_,i)=>id.slice(0,-2)+String(i).padStart(2,'0'))),/30/);
 let calls=0;
 await loadSupplierScope([id,id],async (path,options)=>{
  calls++;assert.equal(path,'rpc/freight_supplier_mail_scope');assert.deepEqual(JSON.parse(options.body),{p_ids:[id]});return [];
 });
 assert.equal(calls,1);
});
test('de-duplicate recipient emails and block stopped, excluded and moved addresses',()=>{
 const ids=Array.from({length:6},(_,i)=>id.slice(0,-1)+i);
 const rows=ids.slice(0,-1).map((id,index)=>({...supplier,id,reason:'',company_name:'Supplier '+index}));
 rows[2].email='other@example.test';
 rows[2].reason='永久退信';
 rows[3].status='inactive';
 rows[4].email='new@example.test';
 const initial=planSupplierRecipients(ids,rows);
 assert.deepEqual(initial.ready.map(r=>r.id),[ids[0],ids[4]]);
 assert.deepEqual(initial.skipped.map(r=>r.reason),['与本批其他供应商邮箱相同。','永久退信','该供应商已暂停合作或被列入黑名单。','供应商不存在或无法读取。']);
 const selected=new Map(initial.ready.map(r=>[r.id,r.email.toLowerCase()]));
 const current=planSupplierRecipients(ids,rows.map((r,i)=>i===4?{...r,email:'changed@example.test'}:r),selected);
 assert.deepEqual(current.ready.map(r=>r.id),[ids[0]]);
 assert.match(current.skipped.find(r=>r.id===ids[4]).reason,/邮箱已变更/);
 assert.throws(()=>planSupplierRecipients([ids[0]],[rows[0],rows[1]]),/不完整/);
});
test('supplier page keeps both single and batch compose in the embedded frame',()=>{
 const app=readFileSync(new URL('../src/app.js',import.meta.url),'utf8');
 const inline=readFileSync(new URL('../src/supplier-inline-mail.js',import.meta.url),'utf8');
 const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
 assert.match(app,/openSupplierInlineMail\(\[id\]\)/);
 assert.match(inline,/supplier_inline=/);
 assert.match(inline,/dialog.showModal\(\)/);
 assert.match(html,/id="supplier-mail-write"/);
});
