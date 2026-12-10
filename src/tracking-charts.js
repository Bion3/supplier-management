import {stats,TRACKING_ORIGIN} from './tracking-model.js';
const dispatchBasis='优先按起运站实际发车起算；缺实发时刻时，按已确认的班次发运日估算。';
export const trackingMetrics=Object.freeze([
 {key:'xianBorderDays',label:'起运站 → 哈方口岸',basis:'起运站发运 → 哈方口岸实到。'+dispatchBasis,estimated:true},
 {key:'borderDays',label:'哈方口岸停留',basis:'哈方口岸实到 → 同一口岸实发。仅统计口岸停留，不含起运站出发至口岸的时间。',estimated:false},
 {key:'xianBrestDays',label:'起运站 → 布列斯特',basis:'起运站发运 → 布列斯特实到（正常箱参考）。'+dispatchBasis,estimated:true},
 {key:'xianMalaDays',label:'起运站 → 马拉',basis:'起运站发运 → 马拉实到（正常箱参考）。'+dispatchBasis,estimated:true}
]);
const valid=n=>Number.isFinite(n)&&n>=0;
const format=n=>n.toFixed(1)+' 天';
export function trackingChartData(trains,metricKey){
 const metric=trackingMetrics.find(x=>x.key===metricKey)||trackingMetrics[0];
 const operators=new Map(),routes=new Map();
 for(const t of trains){
  const origin=t.origin||TRACKING_ORIGIN,key=origin+' · '+(t.operator||'未注明运营商');
  if(!operators.has(key))operators.set(key,{values:[],estimated:0});
  const group=operators.get(key),value=t[metric.key];
  if(valid(value)){group.values.push(value);if(metric.estimated&&(t.dispatchPrecision==='day'||!t.departure&&t.planned))group.estimated++;}
  for(const d of t.dests||[]){
   if(d.complete===false||!valid(d.totalDays))continue;
   const name=(t.operator||'未注明运营商')+' · '+origin+' → '+d.dest;
   if(!routes.has(name))routes.set(name,{values:[],estimated:0});
   const route=routes.get(name);route.values.push(d.totalDays);if(d.dateBased)route.estimated++;
  }
 }
 const summarize=([name,data])=>({name,...stats(data.values),estimated:data.estimated});
 return {metric,operators:[...operators].map(summarize).sort((a,b)=>a.name.localeCompare(b.name,'zh-CN')),
  routes:[...routes].map(summarize).sort((a,b)=>b.n-a.n||a.median-b.median||a.name.localeCompare(b.name,'zh-CN'))};
}
export function drawTrackingCharts(trains,{metric,operatorRoot,routeRoot,note,basis}){
 const data=trackingChartData(trains,metric);
 basis.textContent=data.metric.basis;
 const node=(tag,text,cls)=>{const e=document.createElement(tag);if(text)e.textContent=text;if(cls)e.className=cls;return e;};
 function render(root,entries,isRoute){
  root.replaceChildren();
  if(!entries.some(x=>x.n)){root.append(node('p',isRoute?'所选范围暂无已到齐、可计算的全程样本。':'所选范围暂无可用时效节点。','tracking-chart-empty'));return;}
  const max=Math.max(1,...entries.map(x=>isRoute?(x.n>=3?x.p90:x.median)||0:x.mean||0));
  const list=node('ul',null,'tracking-chart-list');
  for(const e of entries){
   const row=node('li',null,'tracking-chart-row'),head=node('div',null,'tracking-chart-label');
   head.append(node('strong',e.name),node('span',e.n?e.n+' 班'+(e.estimated?' · '+e.estimated+' 班日级估算':''):'暂无样本'));
   row.append(head);
   if(e.n){
    const strip=(label,value,tone)=>{
     const line=node('div',null,'tracking-chart-bar '+tone);
     if(label)line.append(node('span',label,'tracking-chart-series'));
     const track=node('span',null,'tracking-chart-track'),fill=node('span',null,'tracking-chart-fill');
     track.setAttribute('aria-hidden','true');
     fill.style.width=100*value/max+'%';track.append(fill);
     line.append(track,node('strong',format(value),'tracking-chart-value'));return line;
    };
    row.append(strip(isRoute?'中位':'平均',isRoute?e.median:e.mean,'primary'));
    if(isRoute&&e.n>=3)row.append(strip('P90',e.p90,'secondary-bar'));
    else if(isRoute&&e.n<3)row.append(node('small','少于 3 班，暂不显示 P90。','tracking-chart-empty'));
   }
   list.append(row);
  }
  root.append(list);
 }
 render(operatorRoot,data.operators,false);render(routeRoot,data.routes.slice(0,8),true);
 note.textContent='起运站发运 → 同班同站最后一箱实到。'+(data.routes.length>8?'先展示样本最多的 8 组（共 '+data.routes.length+' 组）。切换目的站可查看其他线路。':'只计已到齐的班次；P90 表示约九成样本不超过的时长。');
}
