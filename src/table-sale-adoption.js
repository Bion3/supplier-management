import {beijingDate,procurementSaleSource} from './approved-sales-model.js';
const incompleteNotes=/另计|另收|单询|另询|费用待|待确认|需确认|待填|仅人工|限班次|尚未放箱/;
const round=n=>Math.round((n+Number.EPSILON*Math.max(1,n))*10000)/10000;
export function websiteAdoption(kind,row,record,today=beijingDate()){
 const mode=kind==='fcl_rail'?'fcl':kind==='lcl_plan'?'lcl':'';
 if(!mode)return {reason:'该分项只用于内部组合成本'};
 const q=mode==='fcl'?row.quote:row.inputs;
 const indicative=mode==='fcl'?q?.scope==='站到站（仅人工核价）':
  [true,'true'].includes(q?.manualPricingOnly)||q?.scope?.includes('仅人工核价')||incompleteNotes.test(q?.notes||'');
 const source=procurementSaleSource(indicative
  ? mode==='fcl'?{...row,quote:{...q,scope:'站到站',manualPricingOnly:false}}
   :{...row,inputs:{...q,manualPricingOnly:false}}
  :row,mode,today);
 if(source&&indicative)source.indicative=true;
 if(row.status!=='confirmed')return {reason:'采购价未启用'};
 const from=mode==='fcl'?q?.validFrom:row.valid_from;
 const until=mode==='fcl'?q?.validUntil:row.valid_until;
 if(!from||!until||from>until)return {reason:'有效期缺失或有误'};
 if(until<today)return {reason:'采购价已过期'};
 if(q?.departures&&(!Array.isArray(q.departures)||q.departures.length))return {reason:'需核对指定班次'};
 if(!indicative&&([true,'true'].includes(q?.manualPricingOnly)||q?.scope?.includes('仅人工核价')))return {reason:'仅人工核价，需核实附加费和订舱条件'};
 if([true,'true'].includes(q?.unreleasedOnly)||q?.trainFrom||q?.trainUntil)return {reason:'限放箱或班次，需人工确认'};
 if(!indicative&&mode==='fcl'&&q?.scope!=='站到站')return {reason:'计价范围不是标准站到站'};
 if(!source)return {reason:mode==='lcl'?'拼箱单价、重抛比或每票费未核清':'仅人工核价或计价条件不完整'};
 if(!indicative&&incompleteNotes.test(q?.notes||''))return {reason:'另计费用或条件还需核实'};
 if(mode==='fcl'&&(source.currency!=='USD'||!Array.isArray(source.fees)||source.fees.length||!['柜',q.container].includes(q.unit)))return {reason:'需费用完整的美元整柜站到站价'};
 const least=q?.railUnitCost?.minimum;
 if(mode==='lcl'&&(least===null||least===undefined||least===''||!Number.isFinite(Number(least))||Number(least)<0))return {reason:'最低运费还需核实，无则填 0'};
 const key=mode==='fcl'?'price':'unit';
 const fixed=Number(record?.operation_fees?.[key]??0),percent=Number(record?.operation_percentages?.[key]??10);
 if(!Number.isFinite(fixed)||fixed<0||!Number.isFinite(percent)||percent<0||percent>300)return {reason:'加价金额或比例无效'};
 const n=round(source.cost+round(fixed+source.cost*percent/100));
 const amount=Math.round((n+Number.EPSILON*Math.max(1,n))*100)/100;
 if(!(amount>0))return {reason:'有效销售价必须大于 0'};
 return {source,amount,payload:{id:row.id,updated_at:record?.updated_at??null,website_amount:amount}};
}
export function planTableAdoption(kind,rows,recordFor,today=beijingDate()){
 const adopt=[],skip=[];
 for(const row of rows){const match=websiteAdoption(kind,row,recordFor(row),today);(match.reason?skip:adopt).push({row,...match});}
 return {adopt,skip};
}
export function sameAdoptionPrices(a,b){
 if(a.adopt.length!==b.adopt.length)return false;
 const expected=new Map(a.adopt.map(x=>[x.row.id,x.amount]));
 return b.adopt.every(x=>expected.get(x.row.id)===x.amount);
}
