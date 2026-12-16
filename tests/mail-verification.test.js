import test from 'node:test';
import assert from 'node:assert/strict';
import {pendingVerificationRows,verificationRequests} from '../src/mail-verification.js';
import {pendingMailQuery,pendingMailScope} from '../src/daily-pending-mail.js';
import {verifyPendingContacts} from '../server/mail-contact-verification.js';

test('只送出待核实且已去重的邮箱记录',()=>{
 const pending={id:'new',channel:'邮箱',status:'待核实',value:'new@example.test'};
 assert.deepEqual(pendingVerificationRows([pending,pending,{...pending,id:'good',status:'有效'},{...pending,id:'bad',status:'失效'},{...pending,id:'phone',channel:'电话'}]),[pending]);
});
test('自动核实请求批次符合条数与字节上限',()=>{
 const rows=Array.from({length:69},(_,i)=>({id:String(i),value:'测'.repeat(i%2===0?450:10)+'@example.test'}));
 const requests=verificationRequests(rows);
 assert.deepEqual(requests.flatMap(r=>JSON.parse(r.body).contacts),rows);
 assert.ok(requests.every(r=>r.count<=25&&Buffer.byteLength(r.body)<=9500));
});
test('自动核实立即保存可用结果，保护停发、跨公司停发、失效、目录群发范围以及并发修改',async()=>{
 const ids=['eligible','optout','duplicated','old-bounce','timeout','invalid','directory','excluded','race','edited','missing'];
 const records=ids.slice(0,-1).map(id=>({id,value:id+'@example.test',company_id:id==='directory'?'dir-1':id==='excluded'?'excluded':'crm-1',channel:'邮箱',status:id==='old-bounce'?'失效':'待核实',email_allowed:id!=='optout',updated_at:'2026-12-16T07:00:00.000Z'}));
 const selection=ids.map(id=>({id,value:(id==='edited'?'old':id)+'@example.test'}));
 const writes=[];
 const request=async(path,options)=>{
  const u=new URL(path,'https://crm.test');
  if(u.pathname.endsWith('/freight_mail_email_blocked'))return JSON.parse(options.body).p_email.startsWith('duplicated@');
  if(u.pathname.endsWith('/freight_companies'))return [{id:'crm-1'},{id:'dir-1'},{id:'excluded',development_stage:'暂不开发'}];
  if(!options)return records;
  assert.equal(u.searchParams.get('channel'),'eq.邮箱');
  assert.equal(u.searchParams.get('status'),'eq.待核实');
  assert.match(u.searchParams.get('updated_at'),/^eq\./);
  const id=u.searchParams.get('id').slice(3),row=records.find(r=>r.id===id);
  assert.equal(u.searchParams.get('value'),'eq.'+row.value);
  const patch=JSON.parse(options.body);
  assert.equal(Object.hasOwn(patch,'email_allowed'),false);
  if(patch.status==='有效')assert.equal(u.searchParams.get('email_allowed'),'eq.true');
  if(id==='race')return [];
  writes.push(id);return [{...row,...patch}];
 };
 const check=async addresses=>{
  assert.ok(!addresses.some(e=>/^(old-bounce|edited|missing)@/.test(e)));
  return addresses.map(email=>({email,status:email.startsWith('timeout@')?'unknown':email.startsWith('invalid@')?'invalid':'domain_ok',reason:'fixture'}));
 };
 const out=await verifyPendingContacts(selection,request,{check});
 assert.deepEqual(out.map(x=>x.state),['passed','restricted','restricted','skipped','retry','invalid','restricted','restricted','changed','changed','changed']);
 assert.equal(out[0].row.status,'有效');assert.equal(out[5].row.status,'失效');
 assert.deepEqual(writes.sort(),['eligible','invalid']);
 assert.equal(records[0].status,'待核实');
});
test('每日工作台查询只限待核实邮箱，搜索不能扩大待办范围',()=>{
 const parsed=new URL('https://local.test/'+pendingMailScope('sales_ops@example.test')).searchParams;
 assert.equal(parsed.get('channel'),'eq.邮箱');assert.equal(parsed.get('status'),'eq.待核实');
 assert.equal(parsed.get('value'),'ilike.*sales\\_ops@example.test*');
 assert.equal(pendingMailScope('   '),pendingMailQuery);
 assert.throws(()=>pendingMailScope('a*,or=(status.eq.有效)'),/通配符/);
});
