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
