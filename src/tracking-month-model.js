import {stats} from './tracking-model.js';
import {summarizePlan} from './tracking-plan-model.js';

export const MONTH_MIN=8;
export const MONTH_COVERAGE=.8;
export function offsetMonth(month,by){
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))return '';
 const [y,m]=month.split('-').map(Number);
 return new Date(Date.UTC(y,m-1+by,1)).toISOString().slice(0,7);
}
export function monthlyTracking(points,end,{limit=12,target=20,displayFrom='',historyFrom=''}={}){
 const last=end?.slice(0,7);
 if(!offsetMonth(last,0))return [];
 const actualCutoff=points.map(p=>p.cutoff).filter(Boolean).sort().at(-1);
 const cutoff=actualCutoff&&actualCutoff<end?actualCutoff:end;
 const buckets=new Map();
 for(const p of points){const key=p.departDay?.slice(0,7);if(!buckets.has(key))buckets.set(key,[]);buckets.get(key).push(p);}
 const history=[],result=[];
 for(let month=historyFrom||offsetMonth(last,1-limit);month&&month<=last;month=offsetMonth(month,1)){
  const whole=buckets.get(month)||[],fullSample=summarizePlan(whole,target),fullN=fullSample.completed.length;
  const closed=offsetMonth(month,1)+'-01'<=cutoff,fullEligible=fullN>=MONTH_MIN&&fullN/whole.length>=MONTH_COVERAGE&&closed;
  const trimmed=displayFrom.slice(0,7)===month&&displayFrom>month+'-01';
  const cohort=trimmed?whole.filter(p=>p.departDay>=displayFrom):whole,sample=trimmed?summarizePlan(cohort,target):fullSample,n=sample.completed.length;
  const eligible=!trimmed&&fullEligible;
  const baselineMonths=history.slice(-3);
  const baseline=baselineMonths.length===3?stats(baselineMonths.map(m=>m.median)).median:null;
  const delta=eligible&&baseline!==null?sample.median-baseline:null;
  const tone=delta===null?'neutral':delta>=5?'very-slow':delta>=3?'slow':'normal';
  const status=!cohort.length?'无样本':trimmed?'部分月份':!closed||n/cohort.length<MONTH_COVERAGE?'样本未成熟':n<MONTH_MIN?'样本少':baseline===null?'待积累基准':tone==='very-slow'?'明显变慢':tone==='slow'?'偏慢':'无变慢预警';
  const row={month,cohort,sample,n,eligible,median:sample.median,p80:eligible?sample.p80:null,baselineMonths,baseline,delta,tone,status};
  if(!displayFrom||month>=displayFrom.slice(0,7))result.push(row);
  if(fullEligible)history.push({month,cohort:whole,median:fullSample.median});
 }
 return result;
}
export const monthlyStages=[
 {key:'border',label:'哈方口岸停留'},
 {key:'cisMala',label:'独联体至马拉'},
 {key:'mala',label:'马拉单箱待转'},
 {key:'europe',label:'欧洲段运行'}
];
export function monthlyStageComparison(row,mala=new Map()){
 const prior=row.baselineMonths.length===3?row.baselineMonths.flatMap(x=>x.cohort):[];
 return monthlyStages.map(stage=>{
  const calc=points=>stats(points.map(p=>stage.key==='mala'?mala.get(p.id):p[stage.key]));
  const now=calc(row.cohort),base=calc(prior);
  return {...stage,now,base,delta:row.eligible&&now.n>=3&&base.n>=3?now.median-base.median:null};
 });
}
