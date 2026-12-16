import test from 'node:test';
import assert from 'node:assert/strict';
import {pendingVerificationRows,verificationRequests,MAIL_VERIFICATION_LIMIT} from '../src/mail-verification.js';
import {pendingMailQuery,pendingMailScope} from '../src/daily-pending-mail.js';
import {mailContactReason,eligibleContacts,batchRecipients} from '../src/mail-model.js';
import {draftSendPlan} from '../src/mail-drafts.js';
import {verifyPendingContacts} from '../server/mail-contact-verification.js';

test('只送出未做检查且已去重的邮箱记录',()=>{
 const pending={id:'new',channel:'邮箱',status:'待核实',value:'new@example.test'};
 assert.deepEqual(pendingVerificationRows([pending,pending,{...pending,id:'good',status:'有效',mail_dns_result:'domain_ok'},{...pending,id:'bad',status:'失效'},{...pending,id:'phone',channel:'电话'}]),[pending]);
});
test('自动核实请求批次符合条数与字节上限',()=>{
 const rows=Array.from({length:MAIL_VERIFICATION_LIMIT},(_,i)=>({id:String(i),value:'测'.repeat(i%2===0?450:10)+'@example.test'}));
 const requests=verificationRequests(rows);
 assert.deepEqual(requests.flatMap(r=>JSON.parse(r.body).contacts),rows);
 assert.ok(requests.every(r=>r.count<=25&&Buffer.byteLength(r.body)<=9500));
});
test('自动核实只写域名结果，保护停发、失效与并发修改',async()=>{
 const ids=['eligible','optout','duplicated','old-bounce','timeout','invalid','directory','excluded','race','edited','missing'];
 const records=ids.slice(0,-1).map(id=>({id,value:id+'@example.test',company_id:id==='directory'?'dir-1':id==='excluded'?'excluded':'crm-1',channel:'邮箱',status:id==='old-bounce'?'失效':'待核实',email_allowed:id!=='optout',updated_at:'2026-12-16T07:00:00.000Z'}));
 const selection=ids.map(id=>({id,value:(id==='edited'?'old':id)+'@example.test'}));
 const writes=[];
 const request=async(path,options)=>{
  const u=new URL(path,'https://crm.test');
  if(!options)return records;
  assert.equal(u.searchParams.get('channel'),'eq.邮箱');
  assert.equal(u.searchParams.get('mail_dns_result'),'is.null');
  assert.match(u.searchParams.get('updated_at'),/^eq\./);
  const id=u.searchParams.get('id').slice(3),row=records.find(r=>r.id===id);
  assert.equal(u.searchParams.get('value'),'eq.'+row.value);
  const patch=JSON.parse(options.body);
  assert.equal(Object.hasOwn(patch,'email_allowed'),false);
  assert.equal(Object.hasOwn(patch,'status'),false);
  assert.equal(Object.hasOwn(patch,'mail_send_reviewed_at'),false);
  if(id==='race')return [];
  writes.push(id);return [{...row,...patch}];
 };
 const check=async addresses=>{
  assert.ok(!addresses.some(e=>/^(old-bounce|edited|missing)@/.test(e)));
  return addresses.map(email=>({email,status:email.startsWith('timeout@')?'unknown':email.startsWith('invalid@')?'invalid':'domain_ok',reason:'fixture'}));
 };
 const out=await verifyPendingContacts(selection,request,{check});
 assert.deepEqual(out.map(x=>x.state),['passed','passed','passed','skipped','retry','invalid','passed','passed','changed','changed','changed']);
 assert.equal(out[0].row.mail_dns_result,'domain_ok');assert.equal(out[5].row.mail_dns_result,'invalid');
 assert.equal(out[1].row.email_allowed,false);
 assert.deepEqual(writes.sort(),['directory','duplicated','eligible','excluded','invalid','optout']);
 assert.equal(records[0].status,'待核实');
});
test('每日工作台查询只限待核实邮箱，搜索不能扩大待办范围',()=>{
 const parsed=new URL('https://local.test/'+pendingMailScope('sales_ops@example.test')).searchParams;
 assert.equal(parsed.get('channel'),'eq.邮箱');assert.equal(parsed.get('status'),'eq.待核实');assert.equal(parsed.get('mail_dns_result'),'is.null');
 assert.equal(parsed.get('value'),'ilike.*sales\\_ops@example.test*');
 assert.equal(pendingMailScope('   '),pendingMailQuery);
 assert.throws(()=>pendingMailScope('a*,or=(status.eq.有效)'),/通配符/);
});

test('明确授权可发，无需 DNS；域名检查通过不等于授权，退信和同址停发仍阻止发送',()=>{
 const pending={id:'a',company_id:'crm-a',channel:'邮箱',value:'ok@example.test',status:'待核实',email_allowed:true};
 const manual={...pending,mail_send_reviewed_at:'2026-12-16T08:00:00Z'};
 assert.ok(mailContactReason(pending));
 assert.ok(mailContactReason({...pending,mail_dns_result:'domain_ok'}));
 assert.equal(mailContactReason(manual),'');
 assert.equal(mailContactReason({...manual,mail_dns_result:'invalid'}),'');
 assert.ok(mailContactReason({...manual,status:'失效'}));
 assert.ok(mailContactReason({...manual,email_allowed:false}));
 assert.deepEqual(eligibleContacts([manual,{...manual,id:'b',email_allowed:false}]),[]);
 assert.equal(batchRecipients(new Set(['a']),[manual]).total,1);
 const draft={id:'fixture',company_id:'crm-a',contact_id:'a',recipient:manual.value,status:'draft',subject:'Fixture',body:'Fixture'};
 assert.equal(draftSendPlan([draft],[manual]).eligible.length,1);
 assert.equal(draftSendPlan([draft],[pending]).eligible.length,0);
});
