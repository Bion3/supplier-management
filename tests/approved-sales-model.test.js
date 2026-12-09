import test from 'node:test';
import assert from 'node:assert/strict';
import {eligibleSalesSources,procurementSaleSource,buildApprovedSaleDraft,filterSaleRows,saleDraftIssue,salePublishSelection} from '../src/approved-sales-model.js';
const on='2026-12-10';
const rate={id:'fcl-purchase',origin:'郑州',destination:'华沙',status:'confirmed',quote:{scope:'站到站',currency:'CNY',price:50000,unit:'柜',container:'40HQ',equipment:'SOC',validFrom:'2026-12-01',validUntil:'2026-12-31'}};
const plan={id:'lcl-purchase',origin:'西安',destination:'华沙',status:'confirmed',valid_from:'2026-12-01',valid_until:'2026-12-31',inputs:{railUnitCost:{complete:true,pending:[],unit:160,ratio:500,fees:100,currency:'USD'}}};
const quote={low:'8000',high:'8000',fee:'150',kind:'sale',minimum:'0',checked:true,from:'2026-12-10',until:'2026-12-31'};
test('sales FCL draft pins equipment and entered USD; no purchase amount auto-published',()=>{
 const source=procurementSaleSource(rate,'fcl',on);
 const out=buildApprovedSaleDraft(source,quote,on);
 assert.equal(out.snapshot.inputs.source.currency,'CNY');assert.equal(out.quote.unit_price_low,8000);
 assert.equal(out.quote.equipment,'SOC');assert.equal(out.quote.container,'40HQ');
 assert.equal(out.quote.shipment_fee,150);assert.equal(out.quote.status,'draft');
});
test('draft replacement does not hide still usable cost but approved replacement does',()=>{
 const newer={...rate,id:'version2',supersedes_id:rate.id,status:'draft'};
 assert.deepEqual(eligibleSalesSources([rate,newer],'fcl',on).map(r=>r.id),[rate.id]);
 assert.deepEqual(eligibleSalesSources([rate,{...newer,status:'confirmed'}],'fcl',on).map(r=>r.id),['version2']);
});
test('unknown, expired, manual and conditional inputs stay out of public sales',()=>{
 for(const q of [{scope:'仅国内段'},{validUntil:'2026-12-09'},{manualPricingOnly:true},{unreleasedOnly:true},{trainUntil:'2026-12-25'},{container:'40尺'}])assert.equal(procurementSaleSource({...rate,quote:{...rate.quote,...q}},'fcl',on),null);
 assert.equal(procurementSaleSource({...plan,inputs:{...plan.inputs,manualPricingOnly:true}},'lcl',on),null);
 assert.equal(procurementSaleSource({...plan,inputs:{railUnitCost:{...plan.inputs.railUnitCost,fees:null}}},'lcl',on),null);
});
test('per-ticket, minimum and approved validity are independent for LCL',()=>{
 const source=procurementSaleSource(plan,'lcl',on);
 const payload={...quote,low:'176',high:'176',minimum:'250',fee:'100',kind:'reference'};
 const {quote:x}=buildApprovedSaleDraft(source,payload,on);
 assert.equal(x.ratio,500);assert.equal(x.shipment_fee,100);assert.equal(x.minimum_charge,250);assert.equal(x.display_kind,'reference');
 for(const patch of [{fee:''},{from:'2026-11-30'},{until:'2027-01-01'},{checked:false},{high:'175'}])assert.throws(()=>buildApprovedSaleDraft(source,{...payload,...patch},on));
});

test('select all derives only eligible rows from the current filter',()=>{
 const it=(id,extra={})=>({...buildApprovedSaleDraft(procurementSaleSource(rate,'fcl',on),quote,on).quote,id,origin:'郑州',destination:'华沙',source_snapshot_id:'cost-1',updated_at:'2026-12-10T01:00:00+00:00',...extra});
 const rows=[it('eligible'),it('unreviewed',{pricing_meta:{}}),it('published',{status:'active'}),it('expired',{valid_until:'2026-12-08'}),it('another-lane',{destination:'汉堡'}),it('no-fee',{shipment_fee:null})];
 const visible=filterSaleRows(rows,{query:'郑州 华沙',status:'draft',transport:'fcl'});
 assert.equal(visible.length,4);
 assert.deepEqual(salePublishSelection(visible,new Set(rows.map(r=>r.id)),on),[{id:'eligible',updated_at:rows[0].updated_at}]);
 assert.match(saleDraftIssue(rows[1],on),/核实/);
 assert.match(saleDraftIssue(rows[3],on),/过期/);
 assert.equal(saleDraftIssue(it('future',{valid_from:'2026-12-18'}),on),null);
});
