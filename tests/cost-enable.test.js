import test from 'node:test';
import assert from 'node:assert/strict';
import {blankRate} from '../src/domestic-model.js';
import {blankFcl} from '../src/fcl-rail-model.js';
import {enableCost,prepareCostEnable,latestCosts,prepareCostActivation} from '../src/cost-enable-model.js';
import {matchCosts} from '../src/cost-matching.js';
import {defaults} from '../src/cost-model.js';
const fcl={id:'old',origin:'西安',destination:'汉堡',supplier_id:'supplier',status:'draft',quote:{...blankFcl(),equipment:'SOC',price:8100,validFrom:'2026-11-01',validUntil:'2026-11-30',source:{cell:'G3'}}};
test('mixed selections enable valid records and report invalid and already enabled records',()=>{const r=prepareCostEnable([fcl,{...fcl,id:'missing',quote:{...fcl.quote,price:null}},{...fcl,id:'done',status:'confirmed'}],'fcl');assert.equal(r.ready.length,1);assert.equal(r.skipped.length,2);assert.equal(r.ready[0].quote.price,8100);assert.equal(r.ready[0].quote.validUntil,'2026-11-30');assert.equal(r.ready[0].supersedes_id,'old');assert.equal(fcl.status,'draft');assert.equal(latestCosts([fcl,{...r.ready[0],id:'new'}]).length,1);});
test('shared pickup activation preserves tiers, zeroes and quoted currency',()=>{const row={id:'pickup',kind:'pickup',origin:'通用',destination:'集货仓',supplier_id:null,status:'inactive',quote:{...blankRate(),kind:'pickup',origin:'通用',destination:'集货仓',sharedPickup:true,currency:'USD',rule:'tier',minimum:0,deliveryIncluded:true,tiers:[{minVolume:1,maxVolume:5,minWeight:0,maxWeight:2500,amount:80,unit:'fixed'}]}};const r=enableCost(row,'domestic');assert.equal(r.status,'confirmed');assert.deepEqual(r.quote.tiers,row.quote.tiers);assert.equal(r.quote.minimum,0);assert.equal(r.quote.currency,'USD');});
test('activation does not erase unresolved imported billing conditions or allow automatic incomplete quotes',()=>{const row={id:'rail',origin:'郑州',destination:'汉堡',status:'draft',valid_from:null,valid_until:null,inputs:{mode:'external',selected:0,railRatio:500,fx:7,capacity:60,external:[{supplierId:'supplier',rate:180,ratio:500,fees:null}],importSource:{filename:'source.xlsx'},railUnitCost:{unit:180,ratio:500,minimum:null,fees:null,complete:false,pending:['超量加费待核对']}}};const r=enableCost(row,'rail');assert.equal(r.status,'confirmed');assert.equal(r.inputs.railUnitCost.fees,null);assert.equal(r.inputs.railUnitCost.complete,false);assert.deepEqual(r.inputs.railUnitCost.pending,['超量加费待核对']);assert.equal(matchCosts({origin:'郑州',destination:'汉堡',pieces:1,volume:2,weight:500,date:'2026-11-01'},[],[{...r,id:'new'}]).length,0);});
test('historical domestic imports use route columns when quote fields are blank',()=>{const row={id:'domestic',kind:'linehaul',origin:'宁波',destination:'西安',supplier_id:'supplier',status:'draft',quote:{...blankRate(),rule:'fixed',fixed:300,deliveryIncluded:true}};const r=enableCost(row,'domestic');assert.equal(r.quote.origin,'宁波');assert.equal(r.quote.destination,'西安');assert.equal(r.quote.fixed,300);});
test('preflight isolates an incomplete Warsaw draft and preserves eligible independent prices',()=>{
 const valid={...fcl,origin:'郑州',destination:'华沙',quote:{...fcl.quote,equipment:'COC',validFrom:'2026-12-01',validUntil:'2026-12-31'}};
 const incomplete={...valid,id:'missing',quote:{...valid.quote,equipment:'待确认',price:null}};
 const stale={...valid,id:'stale'};
 const r1={id:valid.id,f:valid.quote.validFrom,u:valid.quote.validUntil};
 const r2={...r1,id:incomplete.id};
 const r3={...r1,id:stale.id};
 const item=row=>({origin:'郑州',destination:'华沙',task:{},versions:[row],draft:[row],active:[]});
 const r=prepareCostActivation({rows:[valid,incomplete],monthly:[item(r1),item(r2),item(r3)],ids:[valid.id,incomplete.id,stale.id],kind:'fcl'});
 assert.deepEqual(r.ready.map(row=>[row.supersedes_id,row.quote.equipment]),[['old','COC']]);
 assert.deepEqual(r.skipped.map(row=>row.reason),['缺项：采购单价、SOC/COC','原价已更新或不再可用']);
 assert.equal(valid.status,'draft');
});
test('Warsaw 2 CBM / 800 kg matches a 420 USD rail cost with one fixed fee',()=>{
 const row={id:'warsaw',origin:'西安',destination:'华沙',status:'confirmed',valid_from:'2026-12-01',valid_until:'2026-12-31',inputs:{
 ...defaults(),mode:'external',external:[{supplierId:'supplier',rate:160,ratio:500,minimum:0,fees:100}],selected:0,
 railUnitCost:{unit:160,currency:'USD',ratio:500,minimum:0,fees:100,complete:true,pending:[]}
 }};
 const match=matchCosts({origin:'西安',destination:'华沙',volume:2,weight:800,pieces:1,date:'2026-12-04'},[],[row])[0];
 assert.equal(match.result.railQty,2);
 assert.equal(match.result.lines.filter(x=>['铁路运费','外配杂费'].includes(x.name)).reduce((total,x)=>total+x.value,0),420);
});
