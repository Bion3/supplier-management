import test from 'node:test';
import assert from 'node:assert/strict';
import {monthDates,monthlyItems} from '../src/monthly-price-model.js';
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
