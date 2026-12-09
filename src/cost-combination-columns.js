const labels={
 fcl:['SOC租箱','国内拖车','整柜铁路'],
 lcl:['国内提货','国内干线','铁路拼箱']
};
export const combinationSegments=transport=>labels[transport]??[];
const byName=(transport,name)=>transport==='fcl'?
 ({'国内拖车':'国内拖车','整箱铁路':'整柜铁路','租箱基础费（不含超期）':'SOC租箱'}[name]||''):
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
  let tag=String(l.basis??'').startsWith('本次手工补充 ')?'':byName(transport,name);
  // Calculator inserts synthetic 0 for omitted station-only domestic segments.
  if(tag&&columns[tag]&&!columns[tag].applicable&&n===0)continue;
  // FCL add-ons (“费用段 / 费用名”) stay in 杂费 even when linked to a base quote.
  if(transport!=='fcl'&&!tag&&l.quoteId)tag=[...entries].find(([,row])=>row?.id===l.quoteId)?.[0];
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

// Reuse the exact same cost categories for the ranked list and the full matrix.
export function fclEstimatePriceColumns(estimate){
 const i=estimate.inputs;
 const sources=[['整柜铁路',i.sources?.rail]];
 if(i.truck)sources.push(['国内拖车',i.sources?.truck]);
 if(i.equipment==='SOC'&&i.rent)sources.push(['SOC租箱',i.sources?.rent]);
 return combinationPriceColumns({estimate,sources,complete:estimate.result.complete},'fcl');
}
