import {DAY,days,stats,TRACKING_ORIGIN,unfinishedProgress} from './tracking-model.js';
const date = x => typeof x==='string'&&/^\d{4}-\d{2}-\d{2}/.test(x)?x.slice(0,10):'';
const duration = x => Number.isFinite(x)&&x>=0;
export const validPlanTarget=x=>Number.isInteger(x)&&x>=1&&x<=90;
export const DEFAULT_PLAN_TARGET=20;
export function shiftPlanDay(day,delta){
 const n=Date.parse(date(day)+'T00:00:00Z');
 return Number.isFinite(n)?new Date(n+delta*DAY).toISOString().slice(0,10):'';
}
export function planningGroups(reports,{end,start=shiftPlanDay(end,-89)}){
 if(!start)return [];
 const groups=new Map(),seen=new Set();
 for(const report of reports){
  const t=report.summary,dispatch=t?.departure||t?.dispatchDate||t?.planned,departDay=date(dispatch);
  if(!departDay||departDay<start||departDay>end)continue;
  // The version's observation (not only the newest file in the workspace) sets the cutoff.
  const sourceDate=date(t.asOf||report.as_of),cutoff=sourceDate?(sourceDate<end?sourceDate:end):'';
  for(const d of t.dests||[]){
   if(!d.dest||d.dest==='未注明')continue;
   const origin=t.origin||TRACKING_ORIGIN,service=t.serviceType||'',operator=t.operator||report.operator||'未注明运营商';
   const key=JSON.stringify([origin,d.dest,operator,service]);
   const unique=JSON.stringify([key,t.key||report.train_key||t.name||report.id]);
   if(seen.has(unique))continue;
   seen.add(unique);
   if(!groups.has(key))groups.set(key,{key,origin,dest:d.dest,operator,service,points:[]});
   const arrival=date(d.arrival);
   const complete=Boolean(cutoff&&d.complete===true&&arrival&&arrival<=cutoff&&duration(d.totalDays));
   // Files specify a day, not an end-of-day clock. Do not call a train late using an assumed later report time.
   const precise=Boolean(t.departure);
   const startClock=precise?Date.parse(t.departure.replace(' ','T').replace(/Z$/,'')+'Z'):Date.parse(departDay+'T00:00:00Z');
   const age=cutoff?(Date.parse(cutoff+'T00:00:00Z')-startClock)/DAY:null;
   const unknown=t.dispatchPrecision==='unverified'||(!complete&&d.complete===true&&(!arrival||!duration(d.totalDays)))||!cutoff||cutoff<departDay||(!Number.isFinite(age)&&!complete);
   groups.get(key).points.push({id:report.id,name:t.name||t.key||report.train_key,departDay,cutoff,precise,age,complete,unknown,unverified:t.dispatchPrecision==='unverified',
    elapsed:complete?d.totalDays:null,arrival:complete?arrival:'',
    progress:!complete?unfinishedProgress(t,d,cutoff):null,
    border:cutoff&&date(t.borderDeparture)&&date(t.borderDeparture)<=cutoff&&duration(t.borderDays)?t.borderDays:null,
    europe:complete&&duration(d.euDays)?d.euDays:null,
    cisMala:date(t.asOf)&&t.asOf<=cutoff&&duration(d.malaDays)?d.malaDays:null});
  }
 }
 return [...groups.values()].sort((a,b)=>b.points.length-a.points.length||a.dest.localeCompare(b.dest)||a.operator.localeCompare(b.operator));
}
export function summarizePlan(points,target){
 const counts={onTime:0,late:0,overdue:0,running:0,unknown:0};
 const outcomes=points.map(p=>{
  const status=p.complete?(p.elapsed<=target?'onTime':'late'):p.unknown?'unknown':p.age>target?'overdue':'running';
  counts[status]++;
  return {...p,status};
 });
 const completed=outcomes.filter(p=>p.complete).sort((a,b)=>a.elapsed-b.elapsed);
 const values=completed.map(p=>p.elapsed),s=stats(values);
 const eligible=counts.onTime+counts.late+counts.overdue;
 return {counts,outcomes,completed,median:s.median,
  p80:s.n>=10&&s.n/points.length>=.8?values[Math.ceil(s.n*.8)-1]:null,
  eligible,rate:eligible?counts.onTime/eligible:null};
}
export const planStages=[{key:'border',label:'哈方口岸停留'},{key:'mala',label:'马拉单箱待转'},{key:'europe',label:'欧洲段运行'}];
export function malaPlanDays(containers,dest,cutoff){
 const rows=(containers||[]).filter(c=>c.dest===dest);
 if(!rows.length)return null;
 const values=rows.map(c=>date(c.euDeparture)&&date(c.euDeparture)<=cutoff?days(c.mala,c.euDeparture):null).filter(duration);
 // Avoid estimating a whole train from a single transfer when most boxes have no paired milestones.
 return values.length>=Math.ceil(rows.length/2)?stats(values).median:null;
}
export function trackingDateWindows(start,end){
 const span=(Date.parse(end+'T00:00:00Z')-Date.parse(start+'T00:00:00Z'))/DAY+1;
 if(!Number.isInteger(span)||span<1)return null;
 return {start,end,span,previousStart:shiftPlanDay(start,-span),previousEnd:shiftPlanDay(start,-1)};
}
export function comparePlanStages(points,end,mala=new Map(),start=shiftPlanDay(end,-29)){
 const range=trackingDateWindows(start,end);
 if(!range)return [];
 return planStages.map(stage=>{
  const value=p=>stage.key==='mala'?mala.get(p.id):p[stage.key];
  const aggregate=(lo,hi)=>stats(points.filter(p=>p.departDay>=lo&&p.departDay<=hi).map(value).filter(duration));
  const now=aggregate(range.start,range.end),previous=aggregate(range.previousStart,range.previousEnd);
  return {...stage,now,previous,delta:now.n>=3&&previous.n>=3?now.median-previous.median:null};
 });
}
