import test from 'node:test';
import assert from 'node:assert/strict';
import {indexCombinationView} from '../src/cost-combination-view.js';
import {orderTableRows} from '../src/table-order.js';

const input={transport:'fcl',station:'郑州',origin:'上海',destination:'汉堡'};
const item=(i,{amount=i,complete=true,equipment='SOC',supplier='甲',origin='郑州',until='2026-12-31'}={})=>({
 sources:[['整柜铁路',{supplier_id:supplier,origin,destination:'汉堡',quote:{equipment}}]],
 estimate:{result:{lines:amount===null?[]:[{name:'整箱铁路',value:amount}],cost:amount,price:amount*2}},
 complete,from:'2026-12-01',until
});
const source=records=>({total:records.length,page:(i,n)=>records.slice(i,i+n)});
const index=(records,opts,context={})=>indexCombinationView(source(records),opts,input,x=>x,{yieldPage:async()=>{},...context});
test('cost sort orders all combinations before pagination, with stable ties and missing amounts last',async()=>{
 const rows=Array.from({length:61},(_,i)=>item(i));
 rows[0]=item(0,{amount:null});rows[55]=item(55,{amount:1});rows[57]=item(57,{amount:0});
 const low=await index(rows,{key:'cost',direction:'ascending'});
 assert.deepEqual(low.slice(0,4),[57,1,55,2]);assert.equal(low.at(-1),0);
 const high=await index(rows,{key:'estimatedSale',direction:'descending'});
 assert.equal(high[0],60);assert.equal(high.at(-1),0);
});
test('cost filters combine station, supplier, equipment and completeness, including later pages',async()=>{
 const rows=Array.from({length:62},(_,i)=>item(i));
 rows[59]=item(59,{equipment:'COC',supplier:'乙公司',origin:'武汉',complete:false});
 rows[60]=item(60,{equipment:'COC',supplier:'乙公司',origin:'武汉'});
 assert.deepEqual(await index(rows,{query:'武汉 乙公司',equipment:'COC',status:'review',key:'fee:整柜铁路'}),[59]);
 assert.deepEqual(await index(rows,{query:'不存在'}),[]);
});
test('cost filtering yields between batches and stops when another filter replaces it',async()=>{
 let cancel=false;
 const r=await index(Array.from({length:62},(_,i)=>item(i)),{key:'expiry'},{yieldPage:async()=>{cancel=true;},cancelled:()=>cancel});
 assert.equal(r,null);
});
test('shared table sort keeps numeric values numeric, empty dates last, and source rows unchanged',()=>{
 const rows=[{n:10},{n:2},{n:null},{n:0}];
 assert.deepEqual(orderTableRows(rows,x=>x.n,'ascending').map(x=>x.n),[0,2,10,null]);
 assert.deepEqual(orderTableRows(rows,x=>x.n,'descending').map(x=>x.n),[10,2,0,null]);
 assert.deepEqual(rows.map(x=>x.n),[10,2,null,0]);
 assert.deepEqual(orderTableRows(['','2026-12-09','2026-12-10'],x=>x,'descending'),['2026-12-10','2026-12-09','']);
});
