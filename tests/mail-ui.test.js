import test from 'node:test';import assert from 'node:assert/strict';
import {filterRecipients,regionInfo,groupNames,batchRecipients,sentRecipientEmails} from '../src/mail-model.js';
import {selectRows,selectionState,emailContactScope} from '../src/mail-model.js';
const companies=[{id:'a',company_name:'浙江客户',addresses:['宁波市海曙区'],role:'直客',status:'合作中'},{id:'b',company_name:'德国代理',region:'德国',role:'海外代理',status:'潜在'}];
const contacts=[{id:'a1',company_id:'a',channel:'邮箱',value:'a@example.com',status:'有效',email_allowed:true,mail_groups:['欧洲','老客户']},{id:'b1',company_id:'b',channel:'邮箱',value:'b@example.com',status:'待核实',email_allowed:true,mail_groups:['欧洲']}];
test('sent email labels use accepted non-test messages and normalized addresses',()=>{const sentEmails=sentRecipientEmails([{recipient:' A@Example.com ',status:'sent',purpose:'开发客户'},{recipient:'b@example.com',status:'scheduled',purpose:'开发客户'},{recipient:'test@example.com',status:'sent',purpose:'测试'}]);assert.deepEqual([...sentEmails],['a@example.com']);assert.deepEqual(filterRecipients(contacts,companies,{sendStatus:'sent',sentEmails}).map(c=>c.id),['a1']);assert.deepEqual(filterRecipients(contacts,companies,{sendStatus:'unsent',sentEmails}).map(c=>c.id),['b1']);});
test('region hints never replace explicit company classifications',()=>{assert.deepEqual(regionInfo(companies[0]),{value:'浙江',inferred:true});assert.deepEqual(regionInfo({...companies[0],region:'上海'}),{value:'上海',inferred:false});assert.equal(regionInfo({addresses:[]}).value,'未填写');});
test('region filter accepts typed country or area fragments',()=>{assert.deepEqual(filterRecipients(contacts,companies,{region:'德'}).map(c=>c.id),['b1']);assert.deepEqual(filterRecipients(contacts,companies,{region:' 江 '}).map(c=>c.id),['a1']);assert.deepEqual(filterRecipients(contacts,companies,{region:'不存在'}),[]);});
test('region/type/status/group/verification/selected filters compose',()=>{assert.deepEqual(filterRecipients(contacts,companies,{region:'浙江',role:'直客',group:'欧洲',status:'合作中',verification:'有效'}).map(x=>x.id),['a1']);assert.equal(filterRecipients(contacts,companies,{group:'不存在'}).length,0);assert.equal(filterRecipients(contacts,companies,{group:'__ungrouped'}).length,0);assert.deepEqual(filterRecipients(contacts,companies,{selectedOnly:true,selected:new Set(['b1'])}).map(x=>x.id),['b1']);assert.deepEqual(filterRecipients(contacts,companies,{sendable:true}).map(x=>x.id),['a1']);});
test('batch preview keeps excess recipients for next batch and blocks unverified selections',()=>{const rows=Array.from({length:12},(_,i)=>({...contacts[0],id:'c'+i,value:'c'+i+'@example.com'}));const result=batchRecipients(new Set(rows.map(x=>x.id)),rows);assert.equal(result.rows.length,10);assert.equal(result.remaining,2);assert.equal(result.total,12);assert.throws(()=>batchRecipients(new Set(['b1']),contacts),/不允许发送/);assert.equal(batchRecipients(new Set(['a1','a2']),[contacts[0],{...contacts[0],id:'a2'}]).total,1);});
test('groups support multiple membership and naming validation',()=>{assert.deepEqual(groupNames(' 欧洲,老客户，欧洲 '),['欧洲','老客户']);assert.throws(()=>groupNames(''));assert.throws(()=>groupNames('x'.repeat(51)));});
test('header checkbox selects/deselects current page while keeping other pages selected',()=>{const previous=new Set(['other-page']);const all=selectRows(previous,contacts);assert.equal(previous.size,1);assert.deepEqual(selectionState(all,contacts),{checked:true,indeterminate:false,disabled:false});assert.deepEqual([...selectRows(all,contacts,false)],['other-page']);assert.equal(selectionState(new Set(['a1']),contacts).indeterminate,true);assert.equal(selectionState(all,[]).disabled,true);});
test('bulk mail permission includes duplicate email records outside current filters',()=>{const duplicate={...contacts[0],id:'other-company',company_id:'b',value:' A@EXAMPLE.COM '};const phone={...duplicate,id:'phone',channel:'电话'};assert.deepEqual(emailContactScope([contacts[0]],[...contacts,duplicate,phone]),['a1','other-company']);});
test('sendable view shows each address once and honors a stop-contact record',()=>{const duplicate={...contacts[0],id:'b2',company_id:'b',value:'A@EXAMPLE.COM'};assert.deepEqual(filterRecipients([contacts[0],duplicate],companies,{sendable:true}).map(c=>c.id),['a1']);assert.deepEqual(filterRecipients([contacts[0],{...duplicate,email_allowed:false}],companies,{sendable:true}),[]);});

test('sendable scope does not treat null permission as allowed or hide an allowed duplicate behind it',()=>{
 const first={...contacts[0],id:'first',email_allowed:null};
 assert.deepEqual(filterRecipients([first,contacts[0]],companies,{sendable:true}).map(c=>c.id),['a1']);
 assert.deepEqual(filterRecipients([first,contacts[0]],companies,{allowed:'no'}).map(c=>c.id),['first']);
});

test('stopped filter includes unverified, invalid and globally blocked emails, without changing underlying flags',async()=>{
 const {mailContactReason}=await import('../src/mail-model.js');
 const backup={...contacts[0],id:'other',value:'A@EXAMPLE.COM',email_allowed:false};
 const invalid={...contacts[0],id:'bad',value:'bad',status:'有效'};
 assert.deepEqual(filterRecipients([...contacts,backup,invalid],companies,{stopped:true}).map(c=>c.id),['a1','b1','other','bad']);
 assert.equal(mailContactReason(contacts[0],new Set()),'');
 assert.equal(mailContactReason(contacts[1],new Set()),'停发、退信或未允许联系');
 assert.equal(mailContactReason(invalid,new Set()),'邮箱失效或格式无效');
 assert.equal(backup.email_allowed,false);
});
