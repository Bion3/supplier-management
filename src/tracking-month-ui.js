import {offsetMonth,monthlyTracking,monthlyStageComparison} from './tracking-month-model.js';
import {planningGroups,malaPlanDays,validPlanTarget,DEFAULT_PLAN_TARGET} from './tracking-plan-model.js';
const $=id=>document.getElementById(id);
const el=(tag,text,cls)=>{const node=document.createElement(tag);if(text!=null)node.textContent=text;if(cls)node.className=cls;return node;};
const svg=(tag,attrs)=>{const node=document.createElementNS('http://www.w3.org/2000/svg',tag);for(const [k,v] of Object.entries(attrs))node.setAttribute(k,v);return node;};
const num=n=>n==null?'—':n.toFixed(1)+' 天';
const signed=n=>n==null?'—':(n>0?'+':'')+n.toFixed(1)+' 天';

function chart(root,rows){
 root.replaceChildren();
 const max=Math.max(5,Math.ceil(Math.max(...rows.flatMap(m=>[m.median??0,m.p80??0]))/5)*5);
 const w=640,x=i=>35+i*(w-70)/Math.max(1,rows.length-1),y=n=>112-n/max*96;
 const plot=svg('svg',{viewBox:'0 0 640 135',role:'img','aria-label':'月度时效折线图。各月数值和样本数见下方月份按钮。'});
 for(const tick of [0,max/2,max]){
  const label=svg('text',{x:0,y:y(tick)+4});label.textContent=tick+'天';plot.append(label,svg('line',{x1:30,x2:620,y1:y(tick),y2:y(tick),class:'month-gridline'}));
 }
 for(const key of ['median','p80']){
  let chunk=[];
  const flush=()=>{if(chunk.length>1)plot.append(svg('polyline',{points:chunk.join(' '),class:key==='p80'?'month-p80-line':'month-median-line'}));chunk=[];};
  rows.forEach((row,i)=>{if(!row.eligible||row[key]==null){flush();return;}chunk.push(x(i)+','+y(row[key]));});flush();
 }
 rows.forEach((m,i)=>{
  const label=svg('text',{x:x(i),y:129,'text-anchor':'middle'});label.textContent=m.month.slice(5)+'月';plot.append(label);
  for(const [key,cls] of [['median','month-dot'],['p80','month-p80-dot']])if(m[key]!==null){
   const dot=svg('circle',{cx:x(i),cy:y(m[key]),r:m.eligible?4:3,class:cls+' '+m.tone+(m.eligible?'':' month-immature-dot')});
   const title=svg('title',{});title.textContent=m.month+' '+(key==='p80'?'P80 ':'中位数 ')+num(m[key])+' · '+m.n+'/'+m.cohort.length+' 班';dot.append(title);plot.append(dot);
  }
 });
 root.append(plot);
}

export function mountMonthlyTracking({readPeriod,readScope,loadHistory,loadContainers,readTarget}){
 const route=$('month-route'),drill=$('month-detail'),root=$('month-rows'),malaButton=$('month-load-mala');
 const cache=new Map();let groups=[],rows=[],source=[],scope={},routeKey='',monthKey='',start='',end='',pending='',loaded=null,loadVersion=0,malaVersion=0,malaBusy=false,malaError='',malaKey='';
 function target(){const value=Number(readTarget());return validPlanTarget(value)?value:DEFAULT_PLAN_TARGET;}
 function stageRows(row){
  const mala=new Map();
  for(const p of [...row.cohort,...row.baselineMonths.flatMap(x=>x.cohort)])if(cache.has(p.id))mala.set(p.id,malaPlanDays(cache.get(p.id),groups.find(g=>g.key===routeKey)?.dest,p.cutoff));
  const rows=monthlyStageComparison(row,mala);
  $('month-stage-rows').replaceChildren(...rows.map(s=>{
   const r=el('tr'),f=v=>v.n?num(v.median)+' / '+v.n+' 班':'—';
   const state=s.key==='mala'&&malaKey!==signature(row)?'按需读取':s.delta===null?'—':signed(s.delta);
   for(const v of [s.label,f(s.now),f(s.base),state])r.append(el('td',v));return r;
  }));
  malaButton.disabled=malaBusy||malaKey===signature(row)&&!malaError;
  malaButton.textContent=malaBusy?'读取中…':malaError?'重试马拉待转':malaKey===signature(row)?'马拉待转已读取':'读取马拉待转';
  $('month-mala-error').textContent=malaError;
 }
 const signature=row=>JSON.stringify([start,end,routeKey,row.month]);
 function drilldown(row){
  $('month-selected').textContent=row.month+' · '+row.status;
  const c=row.sample.counts;
  $('month-selected-counts').textContent='到齐 '+row.n+'/'+row.cohort.length+' 班 · 超期未见到齐 '+c.overdue+' · 尚未超期 '+c.running+' · 资料不足 '+c.unknown;
  const base=row.baselineMonths.length===3?row.baselineMonths.map(m=>m.month).join('、'):'可比月份不足 3 个';
  $('month-baseline').textContent='对照：'+base+(row.baseline===null?'':' · 中位数 '+num(row.baseline));
  const show=[...row.sample.completed].reverse().slice(0,4);
  $('month-slow-list').replaceChildren(...show.map(p=>el('li',p.name+' · '+num(p.elapsed)+(p.precise?'':'（按日估算）'))));
  $('month-slow-list').hidden=!show.length;
  stageRows(row);
 }
 function render(){
  const position=groups.find(g=>g.key===routeKey);$('month-body').hidden=!position;
  if(!position)return;
  rows=monthlyTracking(position.points,end,{target:target(),displayFrom:start,historyFrom:historyFloor()});
  const visible=rows;
  const highlighted=visible.filter(r=>r.tone==='slow'||r.tone==='very-slow');
  $('month-signal').textContent=highlighted.length?highlighted.map(r=>r.month+' '+signed(r.delta)).join('　'):'暂无可确认的变慢月份';
  chart($('month-plot'),visible);
  const fragment=document.createDocumentFragment();
  for(const m of visible){
   const b=el('button',null,'month-entry '+m.tone);b.type='button';b.dataset.month=m.month;
   b.setAttribute('aria-pressed',String(m.month===monthKey));b.disabled=!m.cohort.length;
   b.append(el('strong',m.month),el('span',m.median==null?'—':num(m.median)),el('small',m.n+'/'+m.cohort.length+' 班'),
    el('small',m.delta!==null&&m.delta>=3?signed(m.delta):m.status,'month-flag'));
   fragment.append(b);
  }
  root.replaceChildren(fragment);
  const chosen=visible.find(m=>m.month===monthKey);
  drill.hidden=!chosen;
  if(chosen)drilldown(chosen);
 }
 function resetDrill(){monthKey='';malaVersion++;malaBusy=false;malaError='';malaKey='';}
 const historyFloor=()=>offsetMonth(start.slice(0,7),-11);
 function groupRows(){
  const selected=source.filter(r=>(!scope.matchIds||scope.matchIds.has(r.id))&&(!scope.origin||(r.summary.origin||'西安')===scope.origin)&&(!scope.operator||r.operator===scope.operator));
  const filtered=scope.dest?selected.map(r=>({...r,summary:{...r.summary,dests:r.summary.dests.filter(d=>d.dest===scope.dest)}})):selected;
  groups=planningGroups(filtered,{end,start:historyFloor()+'-01'}).filter(g=>g.points.some(p=>p.departDay>=start));
  if(!groups.some(g=>g.key===routeKey)){routeKey=groups[0]?.key||'';resetDrill();}
  route.replaceChildren(...groups.map(g=>new Option(g.origin+' → '+g.dest+' · '+g.operator+(g.service?' · '+g.service:''),g.key)));
  route.disabled=!groups.length;route.value=routeKey;render();
  $('month-status').textContent=groups.length?'':'所选范围暂无月度样本。';
 }
 async function refresh({reload=false}={}){
  const [from,until]=readPeriod();if(!from||!until||from>until)return;
  if(start!==from||end!==until)resetDrill();
  start=from;end=until;scope=readScope();
  const floor=historyFloor()+'-01',key=floor+'|'+end;
  if(reload)loaded=null;
  if(loaded?.end===end&&loaded.floor<=floor){groupRows();return;}
  if(pending===key)return;
  const current=++loadVersion;pending=key;resetDrill();groups=[];route.disabled=true;route.replaceChildren();
  $('month-status').textContent='正在读取月度摘要…';render();
  try{
   const data=await loadHistory(floor,until);
   if(current!==loadVersion)return;
   source=data;loaded={floor,end:until};groupRows();
  }catch(e){if(current===loadVersion)$('month-status').textContent='月度摘要读取失败，点「刷新」重试。';}
  finally{if(current===loadVersion)pending='';}
 }
 route.onchange=()=>{routeKey=route.value;resetDrill();render();};
 root.onclick=e=>{
  const b=e.target.closest('button[data-month]');if(!b)return;
  resetDrill();monthKey=b.dataset.month;render();[...root.querySelectorAll('button')].find(x=>x.dataset.month===monthKey)?.focus({preventScroll:true});
 };
 malaButton.onclick=async()=>{
  const row=rows.find(m=>m.month===monthKey);if(!row||malaBusy)return;
  const current=++malaVersion;malaBusy=true;malaError='';stageRows(row);
  const ids=[...new Set([...row.cohort,...row.baselineMonths.flatMap(x=>x.cohort)].map(p=>p.id).filter(id=>id&&!cache.has(id)))];
  try{
   for(let i=0;i<ids.length;i+=30){
    if(current!==malaVersion)return;
    const batch=ids.slice(i,i+30),found=await loadContainers(batch),seen=new Map(found.map(x=>[x.id,x.containers]));
    for(const id of batch)if(Array.isArray(seen.get(id)))cache.set(id,seen.get(id));
    if(batch.some(id=>!cache.has(id)))throw Error('明细不完整');
   }
   if(current===malaVersion)malaKey=signature(row);
  }catch(e){if(current===malaVersion)malaError='部分班次明细暂不可用，请重试。';}
  finally{if(current===malaVersion){malaBusy=false;stageRows(row);}}
 };
 return refresh;
}
