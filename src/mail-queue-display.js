import {chinaInput} from './mail-rules.js';

export const isActiveDelivery=row=>row.status==='scheduled'||row.status==='sending';

export function chinaDayStart(now=Date.now()){
 return chinaInput(now).slice(0,10)+'T00:00:00+08:00';
}

export function mailQueueTiming(rows,quota,now=Date.now()){
 const pending=rows.filter(row=>row.status==='scheduled');
 const limits=quota&&quota.day===chinaDayStart(now)&&Number.isInteger(quota.cap)&&quota.cap>0&&Number.isInteger(quota.used)&&quota.used>=0;
 const remaining=limits?Math.max(0,quota.cap-quota.used):null;
 const timing=[];
 if(pending.length){
  const date=pending.reduce((min,row)=>{const t=row.scheduled_at?Date.parse(row.scheduled_at):NaN;return Number.isFinite(t)?Math.min(min,t):min;},Infinity);
  if(remaining===0){
   const today=Date.parse(chinaDayStart(now));
   if(!Number.isFinite(date)||date<today+86400000)timing.push('今日 CRM 额度已用完，超出部分顺延');
  }
  if(Number.isFinite(date)&&date>now)timing.push('最早可发 '+chinaInput(date).slice(5).replace('T',' ')+'（北京时间）');
  else if(remaining!==0)timing.push('等待后台领取');
 }
 if(pending.length||rows.some(row=>row.status==='sending')){
  timing.push(limits?`今日 CRM 剩余 ${remaining} / ${quota.cap} 封（全账号共用）`:'今日 CRM 额度暂未核实');
 }
 return timing.join(' · ');
}
