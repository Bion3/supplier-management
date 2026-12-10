import {DEFAULT_PLAN_TARGET,validPlanTarget,planningGroups,summarizePlan,comparePlanStages,malaPlanDays,trackingDateWindows} from './tracking-plan-model.js';
const el=(tag,text,className)=>{const e=document.createElement(tag);if(text!=null)e.textContent=text;if(className)e.className=className;return e;};
const $=id=>document.getElementById(id);
const num=x=>x==null?'—':x.toFixed(1)+' 天';
const labels={onTime:'按期到齐',late:'超期到齐',overdue:'超期未见到齐',running:'未到齐、尚未超期',unknown:'资料不足'};
const glyph=(tag,attrs)=>{const node=document.createElementNS('http://www.w3.org/2000/svg',tag);for(const [k,v] of Object.entries(attrs))node.setAttribute(k,v);return node;};
function distribution(root,summary,target){
 root.replaceChildren();
 const {completed,median,p80}=summary;
 if(!completed.length){root.append(el('p','此线路在所选区间没有可画的全程样本。'));return;}
 const max=Math.max(10,Math.ceil(Math.max(target,completed.at(-1).elapsed)/5)*5);
 const points=new Map();
 for(const p of completed){const day=Math.round(p.elapsed*2)/2;if(!points.has(day))points.set(day,[]);points.get(day).push(p);}
 const dense=Math.max(...[...points.values()].map(v=>v.length));
 const svg=glyph('svg',{viewBox:'0 0 640 115',role:'img','aria-label':'逐班到齐时效，横轴为天数。各班具体时效在下方明细。'});
 const x=d=>25+d/max*590;
 const tick=Math.ceil(max/5/5)*5;
 for(let d=0;d<=max;d+=tick){
  svg.append(glyph('line',{x1:x(d),x2:x(d),y1:13,y2:88,class:'plan-plot-grid'}));
  const label=glyph('text',{x:x(d),y:105,'text-anchor':'middle'});label.textContent=d+'天';svg.append(label);
 }
 svg.append(glyph('line',{x1:25,x2:615,y1:88,y2:88,class:'plan-plot-grid'}));
 for(const [v,css] of [[median,'plan-p50'],[p80,'plan-p80'],[target,'plan-target']])if(v!==null)svg.append(glyph('line',{x1:x(v),x2:x(v),y1:7,y2:89,class:css}));
 for(const [day,bucket] of points)bucket.forEach((p,i)=>{
  const c=glyph('circle',{cx:x(day),cy:81-i*Math.min(10,65/Math.max(1,dense-1)),r:dense>9?3:4,class:p.precise?'plan-dot':'plan-dot plan-dot-estimate'});
  const title=glyph('title',{});title.textContent=p.name+' · '+num(p.elapsed)+(p.precise?'':' · 日级估算');c.append(title);svg.append(c);
 });
 root.append(svg,el('p','实心：按实发计时 · 空心：按发运日期估算；竖线：中位数 / P80 / 期限。','plan-legend'));
}
const pointText=p=>p? p.locations.join(' / ')+' · '+p.at.replace('T',' ').slice(0,16)+' · '+p.scope:'—';
const progressTime=p=>p?.elapsed==null?'—':num(p.elapsed)+(p.precise?'':'（日期估算）');
function renderUnfinished(root,outcomes){
 root.replaceChildren();
 const pending=outcomes.filter(p=>!p.complete).sort((a,b)=>(b.progress?.at||'').localeCompare(a.progress?.at||'')||b.departDay.localeCompare(a.departDay));
 $('plan-progress-box').hidden=!pending.length;
 for(const p of pending.slice(0,5)){
  const row=el('tr');
  for(const v of [p.name,pointText(p.progress),progressTime(p.progress)])row.append(el('td',v));
  root.append(row);
 }
 $('plan-progress-notice').textContent='截至最近记录，不计入全程。'+(pending.length>5?' 下方逐班明细可看全部 '+pending.length+' 班。':'');
}
function statusSummary(root,summary,target){
 root.replaceChildren();
 const {counts,eligible,rate}=summary;
 for(const [key,label] of Object.entries(labels)){
  const chip=el('div',null,'plan-count plan-'+key);chip.append(el('strong',counts[key]+' 班'),el('span',label));root.append(chip);
 }
 const ratio=rate===null?'暂无可判定的期限样本。':`${target} 天内到齐：${counts.onTime} / ${eligible} 班（${Math.round(rate*100)}%）`;
 $('plan-rate').textContent=ratio;
}
export function mountTrackingPlan({readRows,readPeriod,loadContainers}){
 const route=$('plan-route'),input=$('plan-target'),loader=$('plan-load-mala'),detail=$('plan-detail');
 let target=DEFAULT_PLAN_TARGET,selected='',lastGroup='',malaRequested=false,malaBusy=false,malaError='',version=0;
 const cache=new Map();
 let groups=[],allGroups=[],range=null;
 const stagePoints=group=>allGroups.find(g=>g.key===group.key)?.points||group.points;
 function renderDetail(summary){
  const root=$('plan-detail-rows');root.replaceChildren();
  for(const p of [...summary.outcomes].sort((a,b)=>b.departDay.localeCompare(a.departDay))){
   const row=el('tr');
   for(const value of [p.name,p.departDay,p.cutoff||'—',p.elapsed===null?'—':num(p.elapsed)+(p.precise?'':'（日期估算）'),pointText(p.progress),progressTime(p.progress),labels[p.status]])row.append(el('td',value));
   root.append(row);
  }
 }
 function renderResults(){
  const group=groups.find(g=>g.key===selected);
  const signature=JSON.stringify([selected,range?.start,range?.end,group&&stagePoints(group).map(p=>p.id||p.name)]);
  if(lastGroup!==signature){lastGroup=signature;version++;malaRequested=false;malaBusy=false;malaError='';detail.open=false;}
  $('plan-content').hidden=!group;
  $('plan-empty').hidden=Boolean(group);
  if(!group){$('plan-empty').textContent='此范围暂无可比班次；可换运营商、目的站或截止日期。';return;}
  const summary=summarizePlan(group.points,target);
  const dateScope=group.points.some(p=>p.unverified)?'班次日期（有发运日未核实）':'发运';
  $('plan-summary').textContent=`${group.origin} → ${group.dest} · ${group.operator} · ${group.service||'服务类型未注明'} · ${range.start} 至 ${range.end} ${dateScope} · ${group.points.length} 班`;
  $('plan-median').textContent=num(summary.median);
  $('plan-p80').textContent=summary.p80===null?'暂不显示':num(summary.p80);
  $('plan-coverage').textContent=`已到齐样本 ${summary.completed.length} / ${group.points.length} 班。`;
  distribution($('plan-distribution'),summary,target);
  $('plan-arrival-source').hidden=!(group.operator==='RTSB'&&group.dest==='Malaszewicze');
  statusSummary($('plan-counts'),summary,target);
  renderUnfinished($('plan-progress-rows'),summary.outcomes);
  if(detail.open)renderDetail(summary);
  const peers=groups.filter(g=>g.origin===group.origin&&g.dest===group.dest&&g.service===group.service);
  $('plan-peer').hidden=peers.length<2;
  $('plan-peer-note').textContent=group.service?'仅对照同服务类型；样本有限时不宜判断快慢。':'原表未注明服务类型，仅对照样本，不据此判断运营商快慢。';
  $('plan-peer-rows').replaceChildren(...peers.map(g=>{
   const p=summarizePlan(g.points,target),r=el('tr');
   for(const value of [g.operator,p.completed.length+' / '+g.points.length,num(p.median),num(p.p80),p.eligible?p.counts.onTime+' / '+p.eligible:'—'])r.append(el('td',value));
   return r;
  }));

  const mala=new Map();
  if(malaRequested)for(const p of stagePoints(group))if(cache.has(p.id))mala.set(p.id,malaPlanDays(cache.get(p.id),group.dest,p.cutoff));
  $('plan-previous-range').textContent='前一期：'+range.previousStart+' 至 '+range.previousEnd;
  const stages=comparePlanStages(stagePoints(group),range.end,mala,range.start);
  const root=$('plan-stage-rows');root.replaceChildren();
  for(const stage of stages){
   const row=el('tr');const fmt=s=>s.n?num(s.median)+' / '+s.n+' 班':'— / 0 班';
   const vals=stage.key==='mala'&&(!malaRequested||malaBusy||malaError)?[stage.label,'—','—',malaBusy?'读取中…':malaError?'读取失败，请重试':'按需读取']:
    [stage.label,fmt(stage.now),fmt(stage.previous),stage.delta===null?'样本不足':Math.abs(stage.delta)<.05?'持平':(stage.delta>0?'延长 ':'缩短 ')+num(Math.abs(stage.delta))];
   vals.forEach(v=>row.append(el('td',v)));root.append(row);
  }
  loader.disabled=malaBusy;
  loader.textContent=malaBusy?'正在读取…':malaError?'重试读取马拉待转':malaRequested?'马拉待转已读取':'读取马拉待转';
  loader.disabled=malaBusy||malaRequested&&!malaError;
  $('plan-mala-error').textContent=malaError;
 }
 function render(){
  const [start,end]=readPeriod(),next=trackingDateWindows(start,end);
  if(!next)return;
  if(range?.start!==start||range.end!==end)lastGroup='';
  range=next;
  const data=readRows();
  groups=planningGroups(data,{start,end});
  allGroups=planningGroups(data,{start:range.previousStart,end});
  if(!groups.some(g=>g.key===selected))selected=groups[0]?.key||'';
  route.replaceChildren(...groups.map(g=>new Option(g.origin+' → '+g.dest+' · '+g.operator+(g.service?' · '+g.service:'')+'（'+g.points.length+' 班）',g.key)));
  route.disabled=!groups.length;route.value=selected;renderResults();
 }
 route.onchange=()=>{selected=route.value;renderResults();};
 input.onchange=()=>{const n=Number(input.value);target=validPlanTarget(n)?n:DEFAULT_PLAN_TARGET;input.value=target;renderResults();};
 detail.ontoggle=()=>{if(detail.open)renderResults();};
 loader.onclick=async()=>{
  const group=groups.find(g=>g.key===selected);if(!group||malaBusy)return;
  const current=++version;malaBusy=true;malaRequested=true;malaError='';renderResults();
  try{
   const ids=[...new Set(stagePoints(group).filter(p=>p.id&&!cache.has(p.id)).map(p=>p.id))];
   for(let i=0;i<ids.length;i+=30){
    if(current!==version)return;
    const rows=await loadContainers(ids.slice(i,i+30));
    const received=new Map(rows.map(r=>[r.id,r.containers]));
    for(const id of ids.slice(i,i+30))if(Array.isArray(received.get(id)))cache.set(id,received.get(id));
    if(ids.slice(i,i+30).some(id=>!Array.isArray(received.get(id))))throw Error('部分班次明细暂不可用');
   }
  }catch(e){if(current===version)malaError='马拉明细未读取完整，请重试。';}
  finally{if(current===version){malaBusy=false;renderResults();}}
 };
 return render;
}
