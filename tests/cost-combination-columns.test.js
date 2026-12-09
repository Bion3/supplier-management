import test from 'node:test';
import assert from 'node:assert/strict';
import {combinationPriceColumns as compare,combinationSegments,fclEstimatePriceColumns} from '../src/cost-combination-columns.js';
const row=(sources,lines,complete=true)=>({sources,complete,estimate:{result:{lines,cost:lines.reduce((sum,l)=>sum+l.value,0),price:1200}}});
test('FCL separates base rates from rail and other surcharges without changing the total',()=>{
 const a=compare(row([['国内拖车',{id:'t'}],['整柜铁路',{id:'r'}]],[{name:'国内拖车',value:90},{name:'整箱铁路',value:820},{name:'整箱铁路 / booking',value:30},{name:'custom',value:10}]),'fcl');
 assert.deepEqual(combinationSegments('fcl'),['SOC租箱','国内拖车','整柜铁路']);
 assert.equal(a.columns['整柜铁路'].amount,820);
 assert.deepEqual(a.columns['SOC租箱'],{applicable:false,supplier:undefined,amount:null});
 assert.equal(a.columns['国内拖车'].amount,90);assert.equal(a.extras,40);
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

test('ranked FCL rows separately show box, truck, rail and counted fees from the same estimate',()=>{
 const r=row([],[
  {name:'国内拖车',value:150,quoteId:'t'}, {name:'整箱铁路',value:8000,quoteId:'r'},
  {name:'租箱基础费（不含超期）',value:300,quoteId:'b'},
  {name:'租箱基础费（不含超期） / 调箱',value:30,quoteId:'b'},
  {name:'国内拖车 / 操作费',value:20,quoteId:'t'}, {name:'整箱铁路 / 报关',value:10,quoteId:'r'}
 ]).estimate;
 r.inputs={truck:true,rent:true,equipment:'SOC',sources:{truck:{id:'t'},rail:{id:'r'},rent:{id:'b'}}};
 const split=fclEstimatePriceColumns(r);
 assert.deepEqual(Object.values(split.columns).map(x=>x.amount),[300,150,8000]);
 assert.equal(split.extras,60);assert.equal(split.cost,8510);
});
test('ranked FCL rows distinguish COC no separate box price from a missing matched SOC price',()=>{
 const estimate=row([], [{name:'整箱铁路',value:8000,quoteId:'r'}]).estimate;
 estimate.inputs={truck:false,rent:true,equipment:'COC',sources:{rail:{id:'r'}}};
 const coc=fclEstimatePriceColumns(estimate);
 assert.equal(coc.columns['SOC租箱'].applicable,false);
 assert.equal(coc.extras,null);
 const soc=fclEstimatePriceColumns({...estimate,inputs:{...estimate.inputs,equipment:'SOC'},result:{...estimate.result,complete:false}});
 assert.equal(soc.columns['SOC租箱'].applicable,true);
 assert.equal(soc.columns['SOC租箱'].amount,null);
 assert.equal(soc.estimatedSale,null);
});
