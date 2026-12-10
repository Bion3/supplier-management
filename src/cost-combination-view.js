import {compareTableValue} from './table-order.js';
import {combinationPriceColumns} from './cost-combination-columns.js';

export const combinationRail=item=>item.sources.find(([label])=>label==='整柜铁路'||label==='铁路拼箱')?.[1];
const norm=s=>String(s??'').trim().toLowerCase();
export async function indexCombinationView(audit,{status,equipment,query,key,direction},input,supplier,{cancelled=()=>false,yieldPage=()=>new Promise(resolve=>setTimeout(resolve,0)),progress=()=>{}}={}){
 const terms=norm(query).split(/\s+/).filter(Boolean);
 const result=[];
 for(let offset=0;offset<audit.total;offset+=48){
  if(cancelled())return null;
  const page=audit.page(offset,48);
  for(let i=0;i<page.length;i++){
   const row=page[i], rail=combinationRail(row);
   if(status&&row.complete!==(status==='complete'))continue;
   if(input.transport==='fcl'&&equipment&&(rail?.quote?.equipment||row.estimate?.inputs?.equipment||input.equipment)!==equipment)continue;
   const name=rail?supplier(rail.supplier_id||rail.inputs?.external?.[rail.inputs?.selected]?.supplierId):'';
   const station=rail?.origin||row.estimate?.inputs?.station||input.station;
   if(terms.length){
    const haystack=norm([input.origin,station,rail?.destination||input.destination,name,...row.sources.filter(([,x])=>x&&x!==rail).map(([,x])=>supplier(x.supplier_id||x.inputs?.external?.[x.inputs?.selected]?.supplierId))].join(' '));
    if(!terms.every(t=>haystack.includes(t)))continue;
   }
   let value;
   if(key==='station')value=station;
   else if(key==='supplier')value=name;
   else if(key==='expiry')value=row.from&&row.until&&row.from>row.until?null:row.until;
   else if(key){
    const split=combinationPriceColumns(row,input.transport);
    value=key.startsWith('fee:')?split.columns[key.slice(4)]?.amount:split[key];
   }
   result.push({index:offset+i,value});
  }
  progress(Math.min(offset+48,audit.total));
  if(offset+48<audit.total)await yieldPage();
 }
 if(cancelled())return null;
 if(key)result.sort((a,b)=>compareTableValue(a.value,b.value,direction)||a.index-b.index);
 return result.map(entry=>entry.index);
}
