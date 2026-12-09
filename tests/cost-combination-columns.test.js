import test from 'node:test';
import assert from 'node:assert/strict';
import {combinationPriceColumns as compare,combinationSegments} from '../src/cost-combination-columns.js';
const row=(sources,lines,complete=true)=>({sources,complete,estimate:{result:{lines,cost:lines.reduce((sum,l)=>sum+l.value,0),price:1200}}});
test('FCL visible sums retain supplier + rail surcharges under the right segment',()=>{
 const a=compare(row([['国内拖车',{id:'t'}],['整柜铁路',{id:'r'}]],[{name:'国内拖车',value:90},{name:'整箱铁路',value:820},{name:'整箱铁路 / booking',value:30},{name:'custom',value:10}]),'fcl');
 assert.deepEqual(combinationSegments('fcl'),['国内拖车','整柜铁路','SOC租箱']);
 assert.equal(a.columns['整柜铁路'].amount,850);
 assert.deepEqual(a.columns['SOC租箱'],{applicable:false,supplier:undefined,amount:null});
 assert.equal(a.columns['国内拖车'].amount,90);assert.equal(a.extras,10);
 assert.equal(a.cost,950);assert.equal(a.estimatedSale,1200);
});
test('LCL does not show artificial zero for an omitted domestic segment; preserves fixed shipment fees',()=>{
 const a=compare(row([['铁路拼箱',{id:'r'}]],[{name:'国内提货',value:0},{name:'国内干线',value:0},{name:'铁路运费',value:352},{name:'外配杂费',value:100}]),'lcl');
 assert.equal(a.columns['国内干线'].applicable,false);
 assert.equal(a.columns['铁路拼箱'].amount,352);assert.equal(a.extras,100);assert.equal(a.cost,452);
});
test('missing is distinct from omitted, and a subtotal never displays an estimated selling price',()=>{
 const a=compare(row([['国内提货',{id:'p'}],['国内干线',null],['铁路拼箱',{id:'r'}]],[{name:'国内提货',value:50},{name:'铁路运费',value:350}],false),'lcl');
 assert.equal(a.columns['国内干线'].applicable,true);assert.equal(a.columns['国内干线'].amount,null);
 assert.equal(a.cost,400);assert.equal(a.estimatedSale,null);
});

test('no known rate does not display USD 0 even if the internal calculator has a zero accumulator',()=>{
 const r=row([['国内拖车',null],['整柜铁路',null]],[],false);
 const a=compare(r,'fcl');
 assert.equal(a.columns['整柜铁路'].applicable,true);assert.equal(a.cost,null);
 assert.equal(a.estimatedSale,null);
});
test('the table identifies a one-cent display difference without changing the underlying total',()=>{
 const a=compare(row([['国内拖车',{id:'t'}],['整柜铁路',{id:'r'}]],[{name:'国内拖车',value:10.005},{name:'整箱铁路',value:20.005}]),'fcl');
 assert.equal(a.roundingCents,-1);
 assert.ok(Math.abs(a.cost-30.01)<1e-8);
});
