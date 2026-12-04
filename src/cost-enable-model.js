import {activationIssue} from './monthly-price-model.js';
import {truckingVersion as deliveryVersion} from './overseas-delivery-model.js';
import {validateRate} from './domestic-model.js';
import {railUnit} from './rail-unit.js';
import {truckingVersion} from './trucking-model.js';
import {rentalVersion} from './container-rental-model.js';
import {fclVersion} from './fcl-rail-model.js';
export const latestCosts=rows=>{const old=new Set(rows.map(r=>r.supersedes_id).filter(Boolean));return rows.filter(r=>!old.has(r.id));};
export function enableCost(row,kind){
 if(row.status==='confirmed')throw Error('已经启用');
 if(!row.origin?.trim()||!row.destination?.trim())throw Error('起运地或目的地缺失');
 if(kind==='delivery')return deliveryVersion(row,{status:'confirmed'});
 if(kind==='trucking')return truckingVersion(row,{status:'confirmed'});
 if(kind==='rental')return rentalVersion(row,{status:'confirmed'});
 if(kind==='fcl'){
  const q=row.quote||{},missing=[];
  if(!row.supplier_id)missing.push('供应商');
  if(!Number.isFinite(q.price)||q.price<=0)missing.push('采购单价');
  if(!q.currency)missing.push('币种');
  if(!q.container?.trim()||q.container.includes('待确认'))missing.push('箱型');
  if(!['SOC','COC'].includes(q.equipment))missing.push('SOC/COC');
  if(!q.scope?.trim()||q.scope.includes('待确认'))missing.push('计价范围');
  if(missing.length)throw Error('缺项：'+missing.join('、'));
  return fclVersion(row,{status:'confirmed'});
 }
 if(kind==='domestic'){
  const quote=structuredClone(row.quote);quote.status='confirmed';quote.kind=row.kind;quote.origin=row.origin;quote.destination=row.destination;quote.supplier_id=row.supplier_id||quote.supplier_id||null;validateRate(quote);
  return {kind:row.kind,origin:row.origin,destination:row.destination,supplier_id:quote.supplier_id,status:'confirmed',quote,supersedes_id:row.id};
 }
 if(kind!=='rail')throw Error('费用类型无效');
 const inputs=structuredClone(row.inputs),q=inputs.railUnitCost||railUnit(inputs);
 if(!Number.isFinite(q.unit)||q.unit<0)throw Error('铁路单价缺失');
 if(!Number.isFinite(q.ratio)||q.ratio<=0)throw Error('重泡比缺失');
 if(inputs.mode==='external'){const a=inputs.external[inputs.selected];if(!a.supplierId&&(!a.supplierName||/^拼箱商\d+$/.test(a.supplierName)))throw Error('供应商未关联');}
 if(row.valid_from&&row.valid_until&&row.valid_from>row.valid_until)throw Error('有效期顺序错误');
 inputs.railUnitCost=q;
 return {origin:row.origin,destination:row.destination,status:'confirmed',inputs,valid_from:row.valid_from,valid_until:row.valid_until,supersedes_id:row.id};
}
export function prepareCostEnable(rows,kind){const ready=[],skipped=[];for(const row of rows){try{ready.push(enableCost(row,kind));}catch(error){skipped.push({id:row.id,origin:row.origin,destination:row.destination,reason:error.message});}}return {ready,skipped};}

// Does not write anything; both the category and monthly flows use the same validation.
export function prepareCostActivation({rows,monthly,ids,kind}){
 const indexed=new Map();
 for(const item of monthly)for(const row of item.versions)indexed.set(row.id,{item,row});
 const available=new Map(latestCosts(rows).map(r=>[r.id,r]));
 const ready=[],skipped=[];
 for(const id of new Set(ids)){
  const original=available.get(id),entry=indexed.get(id);
  try{
   if(!original)throw Error('原价已更新或不再可用');
   if(original.status!=='draft')throw Error(original.status==='confirmed'?'已经启用':'已停用');
   const issue=activationIssue(entry?.item,entry?.row);if(issue)throw Error(issue);
   const payload=enableCost(original,kind);
   if(kind==='rail'&&!payload.inputs.railUnitCost.complete)throw Error('拼箱费用待补：'+(payload.inputs.railUnitCost.pending?.join('、')||'计费范围及每票费用'));
   ready.push(payload);
  }catch(error){skipped.push({id,origin:original?.origin||entry?.item.origin,destination:original?.destination||entry?.item.destination,reason:error.message});}
 }
 return {ready,skipped};
}
