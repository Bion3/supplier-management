import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {supplierPurposes,supplierMailURL,supplierMailReason,buildSupplierMessage} from '../src/supplier-mail.js';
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
test('server accepts one supplier draft through the queue RPC, never through direct SMTP or a bulk batch',async()=>{
 let prepared=0;
 const draft={id,supplier_id:id,purpose:'供应商询价',subject:'Rail quote',body:'Please quote the route.',recipient:'ops@example.test',status:'draft'};
 const make=(row=draft)=>makeService({password:'fixture',workerSecret:'fixture',createTransport:()=>assert.fail('SMTP must not run'),fetcher:async url=>{
  const path=new URL(url).pathname.split('/').at(-1);
  if(path==='user')return Response.json({id:'person'});
  if(path==='freight_mail_access')return Response.json([{user_id:'person'}]);
  if(path==='freight_mail_messages')return Response.json([row]);
  assert.equal(path,'freight_mail_prepare_batch');
  prepared++;return Response.json([{id,status:'scheduled'}]);
 }});
 assert.equal((await make().prepareBatch([id],new Date().toISOString(),'test'))[0].status,'scheduled');
 await assert.rejects(make().send(id,'test'),/后台队列/);
 await assert.rejects(make().prepareBatch([id,'12345678-1234-1234-1234-123456789013'],new Date().toISOString(),'test'),/逐封/);
 await assert.rejects(make({...draft,body:'[Fill in: route]'}).prepareBatch([id],new Date().toISOString(),'test'),/标出/);
 assert.equal(prepared,1);
});
