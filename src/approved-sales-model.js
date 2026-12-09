export const beijingDate=(d=new Date())=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).format(d);
const datePattern=/^\d{4}-\d\d-\d\d$/;
const bool=v=>v===true||v==='true';
const finite=v=>v!==null&&v!==undefined&&String(v).trim()!==''&&Number.isFinite(Number(v));
const nonnegative=v=>finite(v)&&Number(v)>=0;
const positive=v=>finite(v)&&Number(v)>0;
const boxes={'20尺':'20GP','20GP':'20GP','40HQ':'40HQ','45尺':'45HQ','45HQ':'45HQ'};
export function procurementSaleSource(row,transport,today=beijingDate()){
 if(row.status!=='confirmed')return null;
 const q=transport==='fcl'?row.quote:row.inputs;
 if(!q||bool(q.manualPricingOnly)||bool(q.unreleasedOnly)||q.trainFrom||q.trainUntil||q.departures?.length)return null;
 const from=transport==='fcl'?q.validFrom:row.valid_from;
 const until=transport==='fcl'?q.validUntil:row.valid_until;
 if(!datePattern.test(from||'')||!datePattern.test(until||'')||until<today||from>until)return null;
 const base={id:row.id,origin:row.origin,destination:row.destination,from,until,transport};
 if(transport==='fcl'){
  const box=boxes[q.container];
  if(q.scope!=='站到站'||!box||!['COC','SOC'].includes(q.equipment)||
   !['柜',q.container,box].includes(q.unit)||!positive(q.price)||!['USD','CNY','EUR'].includes(q.currency))return null;
  return {...base,box,equipment:q.equipment,cost:Number(q.price),currency:q.currency,notes:q.notes||'',fees:q.fees||[]};
 }
 const r=q.railUnitCost;
 if(!r||!bool(r.complete)||!Array.isArray(r.pending??[])||(r.pending??[]).length||
  !positive(r.unit)||!positive(r.ratio)||!nonnegative(r.fees)||r.currency!=='USD')return null;
 return {...base,cost:Number(r.unit),currency:'USD',ratio:Number(r.ratio),ticketCost:Number(r.fees),minimumCost:Number(r.minimum||0),notes:q.notes||''};
}
export function eligibleSalesSources(rows,transport,today=beijingDate()){
 const replaced=new Set(rows.filter(r=>r.status!=='draft').map(r=>r.supersedes_id).filter(Boolean));
 return rows.filter(r=>!replaced.has(r.id)).map(r=>procurementSaleSource(r,transport,today)).filter(Boolean);
}
export function buildApprovedSaleDraft(source,form,today=beijingDate()){
 if(!source)throw Error('没有可用于官网报价的已启用采购版本');
 if(!nonnegative(form.fee)||!nonnegative(form.minimum)||!positive(form.low)||!positive(form.high)||Number(form.high)<Number(form.low))throw Error('请分别填写有效销售单价、最低运费、每票费；核实无另计费时填 0。');
 if(!['sale','reference'].includes(form.kind))throw Error('请选择对外价格类型。');
 if(!datePattern.test(form.from)||!datePattern.test(form.until)||form.from<source.from||form.until>source.until||form.until<today||form.from>form.until)throw Error('销售效期必须在采购版本有效期内。');
 if(!form.checked)throw Error('请核实所有按柜/按方费用、每票费及站到站范围。');
 const fcl=source.transport==='fcl';
 const inputs={sourceId:source.id,origin:source.origin,destination:source.destination,transport:source.transport,scope:'port_to_port',source:{...source}};
 const result={complete:true,cost:source.cost,currency:source.currency,feeTermsChecked:true};
 return {snapshot:{route:source.origin+' → '+source.destination,inputs,result},quote:{
  origin:source.origin,station:source.origin,destination:source.destination,transport:source.transport,service_scope:'port_to_port',
  container:fcl?source.box:null,equipment:fcl?source.equipment:null,unit:fcl?'container':'billable_cbm',currency:'USD',
  unit_price_low:Number(form.low),unit_price_high:Number(form.high),minimum_charge:Number(form.minimum),shipment_fee:Number(form.fee),
  ratio:fcl?null:source.ratio,valid_from:form.from,valid_until:form.until,display_kind:form.kind,status:'draft',
  pricing_meta:{sourceId:source.id,feeTermsChecked:true}
 }};
}

export function filterSaleRows(rows,{transport='',status='draft',query=''}={}){
 const terms=query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
 return rows.filter(r=>(!transport||r.transport===transport)&&(!status||r.status===status)&&
  terms.every(term=>[r.origin,r.destination,r.container,r.equipment].join(' ').toLocaleLowerCase().includes(term)));
}

export function saleDraftIssue(row,today=beijingDate()){
 if(row.status!=='draft')return '不是销售草稿';
 if(!['sale','reference'].includes(row.display_kind)||row.pricing_meta?.feeTermsChecked!==true||
    !row.source_snapshot_id||!row.updated_at)return '缺少报价类型、费用核实或成本快照';
 if(!datePattern.test(row.valid_from||'')||!datePattern.test(row.valid_until||'')||
    row.valid_until<today||row.valid_until<row.valid_from)return '有效期未填或已过期';
 if(row.currency!=='USD'||!['port_to_port','station'].includes(row.service_scope)||
    !positive(row.unit_price_low)||!positive(row.unit_price_high)||Number(row.unit_price_high)<Number(row.unit_price_low)||
    !nonnegative(row.minimum_charge)||!nonnegative(row.shipment_fee))return '价格、范围或费用字段不完整';
 if(row.transport==='fcl'&&row.unit==='container'&&['20GP','40HQ','45HQ'].includes(row.container)&&['COC','SOC'].includes(row.equipment))return null;
 if(row.transport==='lcl'&&row.unit==='billable_cbm'&&positive(row.ratio)&&!row.container&&!row.equipment)return null;
 return '缺少箱型、用箱方式或拼箱重抛比';
}

export function salePublishSelection(rows,selected,today=beijingDate()){
 return rows.filter(row=>selected.has(row.id)&&!saleDraftIssue(row,today)).map(({id,updated_at})=>({id,updated_at}));
}
