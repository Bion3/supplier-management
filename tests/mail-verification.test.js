import test from 'node:test';
import assert from 'node:assert/strict';
import {verificationPlan} from '../src/mail-verification.js';
import {pendingMailQuery,pendingMailScope} from '../src/daily-pending-mail.js';

test('批量核实跨页去重，只跳过格式错误，不把停发当作有效性判断',()=>{
 const rows=Array.from({length:215},(_,i)=>({id:'c'+i,channel:'邮箱',value:'c'+i+'@example.com',status:'待核实',email_allowed:true}));
 rows.push({id:'invalid',channel:'邮箱',value:'invalid',status:'待核实'},rows[0],{id:'phone',channel:'电话',value:'123'});
 const blocked={id:'blocked',channel:'邮箱',value:' C5@EXAMPLE.COM ',status:'失效',email_allowed:false};
 const plan=verificationPlan(rows,[...rows,blocked],'有效');
 assert.equal(plan.emails.length,216);assert.equal(plan.updates.length,215);assert.deepEqual(plan.skipped.map(c=>c.id),['invalid']);
 assert.equal(plan.updates.some(c=>c.id==='blocked'),false);assert.equal(rows[0].status,'待核实');
});
test('未允许联系的邮箱可独立核实，不改变邮件联系权限',()=>{
 const rows=[{id:'a',channel:'邮箱',value:'a@example.com',status:'有效',email_allowed:true},{id:'b',channel:'邮箱',value:'b@example.com',status:'待核实',email_allowed:false}];
 const plan=verificationPlan(rows,rows,'有效');assert.equal(plan.unchanged,1);assert.deepEqual(plan.updates.map(c=>c.id),['b']);assert.equal(plan.skipped.length,0);
 assert.equal(verificationPlan(rows,rows,'待核实').updates.length,1);assert.equal(verificationPlan(rows,rows,'失效').updates.length,2);
 assert.equal(rows[1].email_allowed,false);assert.throws(()=>verificationPlan(rows,rows,'未知状态'));
});
test('每日工作台查询只限待核实邮箱，搜索不能扩大待办范围',()=>{
 const parsed=new URL('https://local.test/'+pendingMailScope('sales_ops@example.test')).searchParams;
 assert.equal(parsed.get('channel'),'eq.邮箱');assert.equal(parsed.get('status'),'eq.待核实');
 assert.equal(parsed.get('value'),'ilike.*sales\\_ops@example.test*');
 assert.equal(pendingMailScope('   '),pendingMailQuery);
 assert.throws(()=>pendingMailScope('a*,or=(status.eq.有效)'),/通配符/);
});
