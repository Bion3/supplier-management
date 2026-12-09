const labels={
 fcl:['国内拖车','整柜铁路','SOC租箱'],
 lcl:['国内提货','国内干线','铁路拼箱']
};
export const combinationSegments=transport=>labels[transport]??[];
const byName=(transport,name)=>transport==='fcl'?
 (name.startsWith('国内拖车')?'国内拖车':name.startsWith('整箱铁路')?'整柜铁路':name.startsWith('租箱基础费')?'SOC租箱':''):
 (/^(国内提货|提货费)/.test(name)?'国内提货':name.startsWith('国内干线')?'国内干线':/^(铁路运费|自营铁路折算|外配铁路)/.test(name)?'铁路拼箱':'');

export function combinationPriceColumns(item,transport){
 const result=item.estimate?.result;
 const entries=new Map(item.sources);
 const columns=Object.fromEntries(combinationSegments(transport).map(label=>[label,{
  applicable:entries.has(label),supplier:entries.get(label),amount:null
 }]));
 let extras=null;
 const known=(column,n)=>{column.amount=(column.amount??0)+n;};
 for(const l of result?.lines??[]){
  if(l.value===null||l.value===''||!Number.isFinite(Number(l.value)))continue;
  const n=Number(l.value);
  const name=String(l.name??'');
  let tag=byName(transport,name);
  // Calculator inserts synthetic 0 for omitted station-only domestic segments.
  if(tag&&columns[tag]&&!columns[tag].applicable&&n===0)continue;
  if(!tag&&l.quoteId)tag=[...entries].find(([,row])=>row?.id===l.quoteId)?.[0];
  if(tag&&columns[tag]?.applicable)known(columns[tag],n);
  else extras=(extras??0)+n;
 }
 const knownAmounts=[...Object.values(columns).map(c=>c.amount),extras].filter(Number.isFinite);
 const total=knownAmounts.length&&Number.isFinite(result?.cost)?result.cost:null;
 const cents=n=>Math.round((n+Number.EPSILON*Math.max(1,Math.abs(n)))*100);
 const roundingCents=total===null?0:cents(total)-knownAmounts.reduce((sum,x)=>sum+cents(x),0);
 return {
  columns,extras,cost:total,roundingCents,
  estimatedSale:total!==null&&item.complete&&Number.isFinite(result?.price)?result.price:null
 };
}
