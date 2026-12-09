import test from 'node:test';
import assert from 'node:assert/strict';
import {costCombinationAudit} from '../src/cost-combination-audit.js';
import {estimateFcl} from '../src/cost-unified-model.js';
const date='2026-12-09',period={validFrom:'2026-12-01',validUntil:'2026-12-31'};
const fcl={transport:'fcl',station:'郑州',origin:'上海',destination:'华沙',date,quantity:1,box:'40HQ',equipment:'SOC',truck:true,rent:true,fx:7,eurFx:1.1,profitMode:'markup',profit:10};
const rail=(i,q={})=>({id:'rail-'+i,origin:'郑州',destination:'华沙',supplier_id:'a'+i,status:'confirmed',quote:{container:'40HQ',equipment:'SOC',scope:'站到站',unit:'柜',price:8000+i,currency:'USD',...period,...q}});
const truck=(i,city='上海')=>({id:'truck-'+i,origin:city,destination:'郑州',supplier_id:'b'+i,status:'confirmed',quote:{container:'40HQ',loadingPlace:'上海市,浦东新区',unit:'柜',currency:'CNY',price:7000+i,...period}});
const rent=i=>({id:'rent-'+i,origin:'郑州',destination:'华沙',supplier_id:'c'+i,status:'confirmed',quote:{container:'40HQ',service:'整柜',unit:'柜',currency:'EUR',price:100+i,...period}});
test('all compatible rail, truck and rental choices, without old top-five cuts',()=>{
 const data={fcl:Array.from({length:7},(_,i)=>rail(i)),trucks:Array.from({length:6},(_,i)=>truck(i)),rentals:Array.from({length:4},(_,i)=>rent(i))};
 const audit=costCombinationAudit(fcl,data);
 assert.equal(audit.total,168);
 assert.equal(audit.page(0,12).length,12);
 const last=audit.page(167,12);
 assert.equal(last.length,1);assert.equal(last[0].complete,true);
 assert.deepEqual(last[0].sources.map(([_,r])=>r.id),['truck-5','rail-6','rent-3']);
 assert.equal(last[0].estimate.result.cost,(7005/7)+8006+103*1.1);
 assert.equal(last[0].until,'2026-12-31');
});
test('COC choice only combines supplier permitted empty pickup and excludes SOC rental',()=>{
 const r=rail(1,{equipment:'COC',pickupPlaces:['上海']});
 const audit=costCombinationAudit({...fcl,equipment:'COC'},{fcl:[r],trucks:[truck(1),truck(2,'太仓')],rentals:[rent(1)]});
 assert.equal(audit.total,1);
 assert.deepEqual(audit.page()[0].sources.map(([_,r])=>r.id),['truck-1','rail-1']);
});
test('manual-only and expired rows appear in audit but never become complete',()=>{
 const r=rail(1,{scope:'站到站（仅人工核价）',validUntil:'2026-12-05'});
 const i={...fcl,truck:false,rent:false};
 const audit=costCombinationAudit(i,{fcl:[r]});
 assert.equal(audit.total,1);
 const got=audit.page()[0];
 assert.ok(got.issues.some(x=>x.includes('人工核价')));
 assert.ok(got.issues.some(x=>x.includes('已过期')));
 assert.equal(got.complete,false);
 assert.equal(estimateFcl(i,{fcl:[r]}).available.rail.length,0);
});
const lcl={...fcl,transport:'lcl',scope:'door',pieces:2,volume:3,weight:1600};
const plan={id:'plan',origin:'郑州',destination:'华沙',status:'confirmed',valid_from:period.validFrom,valid_until:period.validUntil,inputs:{mode:'external',capacity:60,fx:7,domesticRatio:300,railRatio:500,railUnitCost:{unit:160,ratio:500,minimum:250,fees:100,complete:true,pending:[],currency:'USD'}}};
const domestic=(id,kind,amount,dest='郑州',shared=false)=>({id,kind,status:'confirmed',origin:'上海',destination:dest,quote:{rule:'fixed',fixed:amount,minimum:0,deliveryIncluded:true,sharedPickup:shared,areas:[],currency:'USD',...period}});
test('LCL composes every pickup and trunk pairing; missing segment does not turn into zero',()=>{
 const pickup1=domestic('p1','pickup',20,'上海'),pickup2=domestic('p2','pickup',30,'上海');
 const l1=domestic('l1','linehaul',40),l2=domestic('l2','linehaul',50);
 const all=costCombinationAudit(lcl,{plans:[plan],domestic:[pickup1,pickup2,l1,l2]});
 assert.equal(all.total,4);
 assert.deepEqual(all.page().map(x=>x.estimate.result.cost).sort((a,b)=>a-b),[672,682,682,692]);
 const partial=costCombinationAudit(lcl,{plans:[plan],domestic:[domestic('p1','pickup',20)]}).page()[0];
 assert.equal(partial.estimate.result.cost,632);
 assert.equal(partial.complete,false);
 assert.ok(partial.issues.some(x=>x.includes('国内干线')));
});

test('automatic cost page scope derives trucking from the selected hub and SOC rent',()=>{
 const i={...fcl,automaticFcl:true,truck:false,rent:false};
 const fromAway=costCombinationAudit(i,{fcl:[rail(1)],trucks:[truck(1),truck(2)],rentals:[rent(1)]});
 assert.equal(fromAway.total,2);
 assert.deepEqual(fromAway.page()[0].sources.map(([name])=>name),['国内拖车','整柜铁路','SOC租箱']);
 const station=costCombinationAudit({...i,origin:'郑州'},{fcl:[rail(1)],trucks:[truck(1),truck(2)],rentals:[rent(1)]});
 assert.deepEqual(station.page()[0].sources.map(([name])=>name),['整柜铁路','SOC租箱']);
});
