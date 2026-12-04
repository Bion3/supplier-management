import test from 'node:test';
import assert from 'node:assert/strict';
import {activationIssue,monthDates,monthlyItems} from '../src/monthly-price-model.js';
const item={id:'a',key:'rental',f:'2026-11-01',u:'2026-12-31',status:'confirmed',renewed:true};
test('carry-forward and new half-month sheet are one price item',()=>{
 const [i]=monthlyItems([item,{...item,id:'b',status:'draft',trainUntil:'2026-12-15'}],'2026-12');
 assert.equal(i.active.length,1);assert.equal(i.draft.length,1);assert.equal(i.coverage,'整月有价');assert.equal(i.renewable,false);
});
test('partial dates and uncovered prior drafts do not confer full coverage or renewal',()=>{
 for(const row of [{...item,f:'2026-12-05'},{...item,trainUntil:'2026-12-15'},{...item,departures:['2026-12-12']}]){
  assert.equal(monthlyItems([row],'2026-12')[0].coverage,'部分日期或有条件');
 }
 const [missing]=monthlyItems([{...item,u:'2026-11-30',status:'draft'}],'2026-12');
 assert.ok(missing.missing);assert.equal(missing.renewable,false);
 assert.equal(monthDates('2027-01').previous,'2026-12-01');
});

test('monthly and detail activation reject ambiguous, paused and conditional drafts',()=>{
 const draft={...item,id:'d',status:'draft'};
 const reason=(rows,notes=[])=>{
  const [group]=monthlyItems(rows,'2026-12',notes);
  return activationIssue(group,group.versions.find(row=>row.id==='d'));
 };
 assert.equal(reason([draft]),'');
 assert.match(reason([draft,item]),/已有启用价/);
 assert.match(reason([draft,{...draft,id:'d2'}]),/多版本/);
 assert.match(reason([draft],[{item_key:draft.key,paused:true}]),/停做/);
 assert.match(reason([{...draft,f:null}]),/有效期/);
 assert.match(reason([{...draft,trainUntil:'2026-12-15'}]),/班次/);
 assert.ok(activationIssue(undefined,undefined));
});

test('dated drafts do not require a second review just because the first half of the month has an enabled price',()=>{
 const active={...item,f:'2026-12-01',u:'2026-12-15'};
 const draft={...item,id:'second',status:'draft',f:'2026-12-16',u:'2026-12-31'};
 const [group]=monthlyItems([active,draft],'2026-12');
 assert.equal(activationIssue(group,group.draft[0]),'');
 const [overlap]=monthlyItems([{...active,u:'2026-12-16'},draft],'2026-12');
 assert.match(activationIssue(overlap,overlap.draft[0]),/有效期重叠/);
 const [conditional]=monthlyItems([active,{...draft,departures:['2026-12-16']}],'2026-12');
 assert.match(activationIssue(conditional,conditional.draft[0]),/班次/);
});
