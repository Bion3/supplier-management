import test from 'node:test';import assert from 'node:assert/strict';
import {assignTemplates,templatePool} from '../src/mail-templates.js';
import {personalise,validateMail} from '../src/mail-model.js';
import {personaliseBody} from '../src/mail-content.js';
test('random templates are allocated per email including two contacts at one company',()=>{
 const recipients=[{id:'a',company_id:'same'},{id:'b',company_id:'same'}],pool=[{id:'first'},{id:'second'}];let n=0;
 const rows=assignTemplates(recipients,pool,()=>n++===0?0:.999);
 assert.deepEqual(rows.map(r=>r.template.id),pool.map(t=>t.id));assert.deepEqual(rows.map(r=>r.contact.id),['a','b']);assert.throws(()=>assignTemplates(recipients,[]),/至少/);
});
test('saved templates are reusable and purpose limits the random pool',()=>{
 const saved={id:'saved',name:'My template',purpose:'开发客户',subject:'Hello',body:'Hello {{name}},'};
 assert.deepEqual(templatePool([saved],'开发客户').filter(t=>t.id==='saved'),[saved]);
 assert.ok(templatePool([saved],'维护客户').every(t=>t.purpose==='维护客户'));
 const mail=validateMail(personalise(saved.subject,{company_name:'Example Ltd'},{name:'Alex'}),personaliseBody(saved.body,{company_name:'Example Ltd'},{name:'Alex'}));
 assert.ok(mail.body.includes('Alex'));
});

test('template editing preserves personalization variables and explicit language',async()=>{
 const {templateEditorPayload,templateLanguage}=await import('../src/mail-templates.js');
 const data=templateEditorPayload({name:'[EN] Trade lanes',language:'en',purpose:'维护客户',subject:'Next shipment for {{company}}',body:'Hello {{name}}, let us know.'});
 assert.equal(data.name,'[EN] Trade lanes');assert.equal(templateLanguage(data),'en');
 assert.equal(data.subject,'Next shipment for {{company}}');assert.match(data.body,/{{name}}/);
 assert.throws(()=>templateEditorPayload({...data,subject:'a\nb'}));
 assert.throws(()=>templateEditorPayload({...data,body:'  '}));
});

test('legacy template cleanup keeps opt-out and does not remove body mentions or custom signatures',async()=>{
 const {templatePool,withoutLegacyTemplateSignature}=await import('../src/mail-templates.js');
 const plain='I’m Benjamin from Eurasiago.\n\nBest regards,\nBenjamin\nEurasiago | China–Europe rail freight\nbenjamin@eurasiago.com\nwww.eurasiago.com\n\nIf this is not relevant, reply and I will stop contacting you.';
 const expected='I’m Benjamin from Eurasiago.\n\nIf this is not relevant, reply and I will stop contacting you.';
 assert.equal(withoutLegacyTemplateSignature(plain),expected);
 assert.equal(withoutLegacyTemplateSignature('您好！\n\nBenjamin｜Eurasiago\nbenjamin@eurasiago.com\n\n如不希望再收到线路更新，回复「退订」即可。'),'您好！\n\n如不希望再收到线路更新，回复「退订」即可。');
 assert.equal(withoutLegacyTemplateSignature('问候\n\nRegards,\nDifferent person'),'问候\n\nRegards,\nDifferent person');
 assert.equal(templatePool([{id:'saved',purpose:'开发客户',body:plain}],'开发客户')[0].body,expected);
});
test('legacy rich template keeps embedded holiday art and the unsubscribe copy',async()=>{
 const {withoutLegacyTemplateSignature}=await import('../src/mail-templates.js');
 const {mailAssetIds,mailContent,packRich}=await import('../src/mail-content.js');
 const id='a'.repeat(64);
 const rich=packRich([{tag:'div',children:['祝圣诞快乐！\n\nBenjamin\nEurasiago｜中欧铁路运输\nbenjamin@eurasiago.com']},{tag:'img',asset:id,alt:'节日贺图',width:640},{tag:'p',children:['回复「退订」即可。']}]);
 const cleaned=withoutLegacyTemplateSignature(rich);
 assert.deepEqual(mailAssetIds(cleaned),[id]);
 assert.match(mailContent(cleaned).text,/祝圣诞快乐.*[\s\S]*退订/);
 assert.doesNotMatch(mailContent(cleaned).text,/benjamin@/);
 assert.equal(withoutLegacyTemplateSignature(cleaned),cleaned);
});

test('reference outreach and general follow-up copy uses language-specific opt-out, real identity, and no rich images',async()=>{
 const {referenceTemplates}=await import('../src/mail-templates.js');
 for(const t of referenceTemplates){
  assert.match(t.body,/Eurasiago/i);
  assert.match(t.body,t.language==='zh'?/退订/:/unsubscribe/i);
  assert.doesNotMatch(t.body,/https?:\/\/|EURASIAGO_RICH_V1|benjamin@|guaranteed/i);
 }
});
test('outreach strips only automatically appended signature images without modifying saved identity',async()=>{
 const {outreachSignature,defaultMailSignature,appendSignature}=await import('../src/mail-signature.js');
 const {packRich,mailAssetIds}=await import('../src/mail-content.js');
 const rich=packRich(['Office team',{tag:'img',asset:'a'.repeat(64),alt:'Graphic',width:320},'\nops@example.test']);
 const body=outreachSignature(rich);
 assert.equal(body,'Office team\nops@example.test');
 assert.equal(mailAssetIds(rich).length,1);
 assert.match(outreachSignature(defaultMailSignature),/Benjamin[\s\S]*benjamin@eurasiago\.com/);
 assert.doesNotMatch(outreachSignature(defaultMailSignature),/\.png/);
 assert.equal(outreachSignature('Plain identity'),'Plain identity');
 assert.equal(outreachSignature(''),'');
 assert.match(appendSignature('Body',body),/ops@example.test/);
});
test('supplier onboarding includes opt-out, operational RFQ templates remain shipment-specific',async()=>{
 const {supplierReferenceTemplates}=await import('../src/supplier-mail-templates.js');
 for(const t of supplierReferenceTemplates){
  if(t.id.includes('onboard'))assert.match(t.body,t.language==='zh'?/退订/:/unsubscribe/i);
  else assert.doesNotMatch(t.body,/退订|unsubscribe/i);
 }
});
