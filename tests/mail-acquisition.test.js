import test from 'node:test';
import assert from 'node:assert/strict';
import {outreachPlan,handoffContacts,previewAdditions} from '../src/mail-acquisition-model.js';
import {filterRecipients} from '../src/mail-model.js';
const now=Date.parse('2026-10-29T08:00:00Z');
const contact=(id,company_id=id,extra={})=>({id,company_id,channel:'邮箱',value:id+'@example.com',status:'有效',email_allowed:true,...extra});
test('preview additions respect duplicate addresses, company limits, outreach history and opt-outs',()=>{
 const contacts=[contact('a','same'),contact('b','same'),contact('duplicate','other',{value:' A@EXAMPLE.COM '}),contact('blocked'),contact('queued'),contact('new'),contact('unverified','pending',{status:'待核实'}),contact('stop','x',{value:'BLOCKED@example.com',email_allowed:false})];
 const messages=[{recipient:'queued@example.com',status:'scheduled'}];
 const rows=[{recipient:'a@example.com',company_id:'same'}];
 const options={onePerCompany:true,now};
 assert.deepEqual(previewAdditions(rows,contacts,messages,options).map(c=>c.id),['new']);
 assert.deepEqual(previewAdditions(rows,contacts,messages,{...options,onePerCompany:false}).map(c=>c.id),['b','new']);
 assert.deepEqual(previewAdditions([],contacts,messages,options).map(c=>c.id),['a','b','new']);
});
test('outreach independently skips blocked, unverified, duplicate and other company mailboxes',()=>{
 const chosen=[contact('a'),contact('b','a'),contact('dup','x',{value:' A@EXAMPLE.COM '}),contact('c','c',{status:'待核实'}),contact('d')];
 const result=outreachPlan(chosen,[...chosen,contact('ban','z',{value:'D@example.com',email_allowed:false})],[],{now,onePerCompany:true});
 assert.deepEqual(result.rows.map(c=>c.id),['a']);assert.deepEqual(result.skipped.map(x=>x.reason),['同公司其他邮箱','重复邮箱','停发、退信或未允许联系','停发、退信或未允许联系']);
 assert.equal(outreachPlan(chosen,chosen,[],{onePerCompany:false,now}).rows.length,3);
});
test('recent sends may be explicitly followed up but queued and uncertain emails always skip',()=>{
 const contacts=['a','b','c','d','e'].map(id=>contact(id));
 const messages=[{recipient:'a@example.com',status:'sent',sent_at:new Date(now-86400000).toISOString()},{recipient:'b@example.com',status:'scheduled'},{recipient:'c@example.com',status:'unknown'},{recipient:'d@example.com',status:'sent',sent_at:new Date(now-31*86400000).toISOString()}];
 assert.deepEqual(outreachPlan(contacts,contacts,messages,{now}).rows.map(c=>c.id),['d','e']);
 assert.deepEqual(outreachPlan(contacts,contacts,messages,{now,recentDays:0}).rows.map(c=>c.id),['a','d','e']);
});
test('handoff only reads the same account and expires after thirty minutes',()=>{
 const h={userId:'u',createdAt:now,companyIds:['a']},contacts=[contact('a'),contact('b')];
 assert.deepEqual(handoffContacts(h,'u',contacts,now).map(c=>c.id),['a']);
 assert.equal(handoffContacts(h,'other',contacts,now),null);assert.equal(handoffContacts(h,'u',contacts,now+1800001),null);
 assert.equal(handoffContacts({...h,createdAt:now+1},'u',contacts,now),null);
});
test('mail filters use CRM stage, source, focus and company-level acquisition groups',()=>{
 const companies=[{id:'a',development_stage:'有意向',is_key_customer:true,source_refs:[{source:'exhibition'},'EU-20261013']},{id:'b',development_stage:'待开发'}];
 assert.deepEqual(filterRecipients([contact('a'),contact('b')],companies,{stage:'有意向',focus:'key',source:'展会展商',group:'EU-20261013'}).map(c=>c.id),['a']);
 assert.equal(filterRecipients([contact('a')],companies,{stage:'待开发'}).length,0);
});

test('multiple emails per company are allowed by default; identical addresses still deduplicate',()=>{
 const rows=[contact('a','same'),contact('b','same'),contact('copy','other',{value:'A@example.com'})];
 assert.deepEqual(outreachPlan(rows,rows,[],{now}).rows.map(c=>c.id),['a','b']);
});
test('historical designated-cargo list and Landbridge directory stay out of outreach',()=>{
 const historical={id:'CO-c742e4dde88f3b258802',development_stage:'待开发'},landbridge={id:'peer',source_refs:[{source:'landbridge'}]},recent={id:'new-direct',role:'直客'};
 const rows=[contact('old',historical.id),contact('peer','peer'),contact('new','new-direct')],companies=[historical,landbridge,recent];
 const plan=outreachPlan(rows,rows,[],{companyRows:companies,now});
 assert.deepEqual(plan.rows.map(c=>c.id),['new']);
 assert.deepEqual(plan.skipped.map(x=>x.reason),['历史指定货直客名单，暂不开发','Landbridge同行名录，暂不发送']);
 assert.deepEqual(filterRecipients(rows,companies,{sendable:true}).map(c=>c.id),['new']);
});

test('daily new customers only stage one eligible unsent email per company, preserving existing selections',async()=>{
 const {newCustomerRecipients}=await import('../src/mail-acquisition-model.js');
 const company=id=>({id,company_name:id,status:'潜在'});
 const email=(id,co,value,extra={})=>({id,company_id:co,channel:'邮箱',status:'有效',email_allowed:true,value,...extra});
 const companies=['new','old','blocked','selected','previous','in-queue','no-permission','pending','same-email','replied'].map(company);
 const contacts=[
  email('a','new','one@example.com'),email('b','new','two@example.com'),
  email('c','old','old@example.com'),
  email('d','blocked','blocked@example.com'),email('e','old','BLOCKED@example.com',{email_allowed:false}),
  email('f','selected','selected@example.com'),email('g','selected','another@example.com'),
  email('h','previous','previous@example.com'),email('i','in-queue','queue@example.com'),
  email('j','no-permission','permission@example.com',{email_allowed:null}),email('k','pending','pending@example.com',{status:'待核实'}),
  email('l','same-email','SELECTED@example.com'),email('m','replied','past@example.com')
 ];
 const messages=[
  {company_id:'previous',purpose:'开发客户',status:'draft',recipient:'other@example.com'},
  {status:'scheduled',recipient:'queue@example.com'},
  {status:'sent',purpose:'维护',recipient:'past@example.com'},
  {status:'sent',purpose:'测试',recipient:'one@example.com',sent_at:'2026-01-01T00:00:00Z'},
 ];
 const selected=new Set(['f']),ids=companies.filter(c=>c.id!=='old').map(c=>c.id);
 const rows=newCustomerRecipients(ids,contacts,companies,messages,selected,{now:Date.parse('2026-12-08T00:00:00Z')});
 assert.deepEqual(rows.map(row=>row.id),['a']);
 assert.deepEqual([...selected],['f']);
});

test('selected company mail blocks a normalized opted-out address outside the scoped contacts',()=>{
 const c={id:'1',company_id:'a',channel:'邮箱',status:'有效',email_allowed:true,value:' Stop@Example.Test '};
 const plan=outreachPlan([c],[c],[],{blockedEmails:new Set(['stop@example.test'])});
 assert.equal(plan.rows.length,0);
 assert.match(plan.skipped[0].reason,/停发/);
});
