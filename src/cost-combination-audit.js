import {candidates,currentLeaves,estimateFcl,estimateLcl,procurementValidity} from './cost-unified-model.js';
import {placeMatches} from './cost-matching.js';
import {pickupCities} from './coc-pickup.js';

const product=group=>group.axes.reduce((total,a)=>total*a.length,1);
const choices=rows=>rows.length?rows:[null];
const avail=(rows,preview)=>currentLeaves(rows.filter(r=>r.status==='confirmed'||preview&&r.status==='draft'));
const tape=s=>String(s||'').trim();
const sourceTuple=(group,index)=>{
 const selected=[];
 for(let j=group.axes.length-1;j>=0;j--){
  const axis=group.axes[j];
  selected[j]=axis[index%axis.length];
  index=Math.floor(index/axis.length);
 }
 return selected;
};
const note=r=>r?.quote?.notes||r?.inputs?.notes||'';
const box=x=>String(x||'').toUpperCase().replace('40HC','40HQ').replace('20尺','20GP').replace('45尺','45HQ');

function fclGroups(input,data){
 const eligible=avail(data.fcl||[],input.preview).filter(r=>
  (!input.station||placeMatches(input.station,r.origin))&&placeMatches(input.destination,r.destination)&&
  ['COC','SOC'].includes(r.quote?.equipment)&&(!input.equipment||input.equipment===r.quote.equipment)&&
  (r.quote.scope==='站到站'||String(r.quote.scope).startsWith('站到站（'))&&
  (box(r.quote.container)===box(input.box)||box(input.box)==='40HQ'&&r.quote.container==='40尺'));
 const rates={trucks:avail(data.trucks||[],input.preview),rentals:avail(data.rentals||[],input.preview)};
 return (eligible.length?eligible:[null]).flatMap((rail)=>{
  const i={...input,auditOnly:true,station:rail?.origin||input.station,equipment:rail?.quote?.equipment||input.equipment||'SOC',quantity:input.quantity||1};
  if(!i.station)return [];
  if(input.automaticFcl){
   i.truck=!!i.origin&&!placeMatches(i.origin,i.station);
   i.rent=i.equipment==='SOC';
  }
  const base=candidates(i,{...rates,fcl:rail?[rail]:[]});
  let trucks=i.truck?base.truck:[];
  if(i.truck&&i.equipment==='COC'&&rail){
   const allowed=pickupCities(rail.quote);
   trucks=trucks.filter(t=>allowed.some(city=>placeMatches(t.origin,city)));
  }
  return [{
   axes:[choices(trucks),choices(base.rent)],
   make(truck,rental){
    const picked={...i,pickupPlace:i.pickupPlace||truck?.origin||''};
    const estimate=estimateFcl(picked,{fcl:rail?[rail]:[],trucks:truck?[truck]:[],rentals:rental?[rental]:[]},
      {rail:rail?.id,truck:truck?.id,rent:rental?.id});
    return {estimate,sources:[['国内拖车',truck],['整柜铁路',rail],['SOC租箱',rental]].filter(([label,r])=>r||label==='整柜铁路'||label==='国内拖车'&&i.truck||label==='SOC租箱'&&i.rent&&i.equipment==='SOC')};
   }
  }];
 });
}
function lclGroups(input,data){
 const valid=avail(data.domestic||[],input.preview);
 const plans=avail(data.plans||[],input.preview).filter(r=>placeMatches(r.destination,input.destination)&&(!input.station||placeMatches(r.origin,input.station)));
 const manualOverride=input.pickupOverride;
 return plans.flatMap(plan=>{
  const same=placeMatches(input.origin,plan.origin);
  const shared=valid.filter(r=>r.kind==='pickup'&&r.quote.sharedPickup&&(!r.quote.areas?.length||r.quote.areas.some(a=>placeMatches(a,input.origin))));
  const direct=valid.filter(r=>r.kind==='pickup'&&!r.quote.sharedPickup&&placeMatches(r.origin,input.origin)&&placeMatches(r.destination,plan.origin));
  const origin=valid.filter(r=>r.kind==='pickup'&&!r.quote.sharedPickup&&placeMatches(r.origin,input.origin)&&placeMatches(r.destination,input.origin));
  const trunk=valid.filter(r=>r.kind==='linehaul'&&placeMatches(r.origin,input.origin)&&placeMatches(r.destination,plan.origin));
  const options=input.scope==='station'||same?[null]:choices(trunk);
  return options.map(linehaul=>({
   axes:[input.scope==='station'||manualOverride?[null]:choices([...shared,...(linehaul?origin:direct)])],
   make(pickup){
    const i={...input,auditOnly:true,station:plan.origin,pickupQuoteId:pickup?.id||'',...(input.scope==='station'?{origin:plan.origin}:{})};
    const estimate=estimateLcl(i,{plans:[plan],domestic:[pickup,linehaul].filter(Boolean)})[0];
    const parts=input.scope==='station'?[]:[['国内提货',pickup],...same?[]:[['国内干线',linehaul]]];
    return {estimate,sources:[...parts,['铁路拼箱',plan]]};
   }
  }));
 });
}
function summarize(record,date){
 const {estimate,sources}=record, r=estimate?.result;
 const issues=[...(r?.pending||[])];
 const dates=[];
 for(const [label,source] of sources){
  if(!source)continue;
  const period=procurementValidity(source,date);
  dates.push({...period,label});
  if(period.needsReview)issues.push(label+'：'+period.status);
  if(source.status!=='confirmed')issues.push(label+'：采购价待确认');
  const q=source.quote||source.inputs;
  if(q?.manualPricingOnly===true||q?.manualPricingOnly==='true')issues.push(label+'：仅人工核价');
  if(/另计|另收|待填|单询|另询|待确认|需确认/.test(note(source)))issues.push(label+'：报价备注含待核费用或条件');
 }
 const from=dates.map(d=>d.from).filter(Boolean).sort().at(-1)||'';
 const until=dates.map(d=>d.until).filter(Boolean).sort()[0]||'';
 if(from&&until&&from>until)issues.push('各分项有效期不重叠');
 const complete=!!r?.complete&&!issues.length;
 return {...record,issues:[...new Set(issues)],dates,from,until,complete};
}
/** Exact count for option axes; only calculate the requested page. No lowest-price truncation. */
export function costCombinationAudit(input,data){
 if(!input?.destination||!['lcl','fcl'].includes(input.transport))return {total:0,page:()=>[]};
 if(input.transport==='fcl')input={...input,box:input.box||'40HQ'};
 const groups=(input.transport==='fcl'?fclGroups:lclGroups)(input,data);
 const indexed=groups.map(g=>({...g,count:product(g)}));
 const total=indexed.reduce((n,g)=>n+g.count,0);
 return {total,page(offset=0,size=12){
  const rows=[];let first=Math.max(0,Math.floor(offset)),left=Math.min(100,Math.max(0,Math.floor(size)));
  for(const g of indexed){
   if(!left)break;
   if(first>=g.count){first-=g.count;continue;}
   for(let i=first;i<g.count&&left;i++,left--){
    const tuple=sourceTuple(g,i);
    try{rows.push(summarize(g.make(...tuple),input.date));}
    catch(error){rows.push({estimate:null,sources:[],issues:['该组需人工核查：'+error.message],dates:[],complete:false});}
   }
   first=0;
  }
  return rows;
 }};
}
