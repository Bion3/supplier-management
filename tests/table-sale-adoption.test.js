import test from 'node:test';
import assert from 'node:assert/strict';
import {websiteAdoption,planTableAdoption,sameAdoptionPrices} from '../src/table-sale-adoption.js';
const now='2026-12-09';
const diesel={id:'one',origin:'郑州',destination:'华沙',status:'confirmed',quote:{price:5850,currency:'USD',unit:'柜',container:'20GP',equipment:'SOC',scope:'站到站',validFrom:'2026-12-01',validUntil:'2026-12-31'}};
const q=base=>({...diesel,quote:{...diesel.quote,...base}});
test('same one price, unchanged cost and exact unit, date, scope',()=>{
 const def=websiteAdoption('fcl_rail',diesel,null,now);
 assert.equal(def.amount,6435);
 const overrides={updated_at:'2026-12-08T07:00:00Z',operation_fees:{price:50},operation_percentages:{price:12}};
 const rate=websiteAdoption('fcl_rail',diesel,overrides,now);
 assert.equal(rate.amount,6602);
 assert.equal(rate.source.equipment,'SOC');
 assert.equal(rate.source.until,'2026-12-31');
 assert.deepEqual(rate.payload,{id:'one',updated_at:overrides.updated_at,website_amount:6602});
 assert.equal(diesel.quote.price,5850);
});
test('validity alone never overrides manual or conditional scopes',()=>{
 for(const value of [{notes:'报关另收'},{fees:[{amount:1}]},{validFrom:''},{validUntil:'2026-12-08'},{equipment:''},{trainFrom:'2026-12-10'},{departures:['2026-12-12']},{currency:'CNY'}]){
  assert.ok(websiteAdoption('fcl_rail',q(value),null,now).reason,JSON.stringify(value));
 }
 const plan=planTableAdoption('fcl_rail',[diesel,q({manualPricingOnly:true})],()=>null,now);
 // The current December fixture dates are also open in the business workspace.
 assert.equal(plan.adopt.length,1);assert.equal(plan.skip.length,1);
});
test('LCL unit price preserves its verified per-shipment fee and minimum',()=>{
 const lcl={id:'lcl',status:'confirmed',origin:'西安',destination:'华沙',valid_from:'2026-12-01',valid_until:'2026-12-31',inputs:{railUnitCost:{unit:160,ratio:500,minimum:250,fees:100,currency:'USD',complete:true,pending:[]}}};
 const p=websiteAdoption('lcl_plan',lcl,null,now);
 assert.equal(p.amount,176);assert.equal(p.source.minimumCost,250);assert.equal(p.source.ticketCost,100);
 assert.ok(websiteAdoption('lcl_plan',{...lcl,inputs:{railUnitCost:{...lcl.inputs.railUnitCost,fees:null}}},null,now).reason);
 assert.equal(sameAdoptionPrices({adopt:[{...p,row:lcl}]},{adopt:[{...p,row:lcl,amount:175}]}),false);
});

test('manual station offers stay indicative and can coexist',()=>{
 const rows=[1,2].map(id=>({...q({scope:'站到站（仅人工核价）',manualPricingOnly:true,notes:'费用另计'}),id}));
 const plan=planTableAdoption('fcl_rail',rows,()=>null,now);
 assert.equal(plan.adopt.length,2);
 assert.ok(plan.adopt.every(item=>item.source.indicative));
});


test('enabled conditional LCL can publish a reference unit rate only when monetary inputs are known',()=>{
 const terms={unit:160,ratio:500,minimum:0,fees:0,currency:'USD',complete:true,pending:[]};
 const row={id:'lcl-reference',status:'confirmed',origin:'郑州',destination:'华沙',valid_from:'2026-12-01',valid_until:'2026-12-31',inputs:{manualPricingOnly:true,railUnitCost:terms}};
 assert.equal(websiteAdoption('lcl_plan',row,null,now).source.indicative,true);
 assert.equal(websiteAdoption('lcl_plan',{...row,inputs:{notes:'订舱条件待确认',railUnitCost:terms}},null,now).source.indicative,true);
 for(const k of ['unit','ratio','minimum','fees']){
  const candidate={...row,inputs:{...row.inputs,railUnitCost:{...terms,[k]:null}}};
  assert.ok(websiteAdoption('lcl_plan',candidate,null,now).reason,k);
 }
 for(const condition of [{departures:['2026-12-20']},{unreleasedOnly:true},{trainUntil:'2026-12-20'}])
  assert.ok(websiteAdoption('lcl_plan',{...row,inputs:{...row.inputs,...condition}},null,now).reason);
 assert.ok(websiteAdoption('lcl_plan',{...row,valid_until:null},null,now).reason);
});
