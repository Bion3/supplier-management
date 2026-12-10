const names={kazakh:'哈方换装口岸',brest:'布列斯特',mala:'马拉舍维奇'};
const $=id=>document.getElementById(id);
const el=(tag,text,style)=>{const node=document.createElement(tag);if(text!=null)node.textContent=text;if(style)node.className=style;return node;};
const days=n=>Number.isFinite(n)?n.toFixed(1)+' 天':'—';

export function mountNodeDwell({readPeriod,readScope,request}){
 const root=$('node-dwell-rows'),note=$('node-dwell-status');
 let active='',loaded='',serial=0,timer,values=[];
 function paint(){
  const max=Math.max(1,...values.map(r=>r.p80Days??r.medianDays??0));
  root.replaceChildren(...[...values].sort((a,b)=>(b.medianDays??-1)-(a.medianDays??-1)).map(r=>{
   const tr=el('tr'),bar=el('div',null,'node-dwell-measure'),track=el('span',null,'node-dwell-track'),fill=el('span',null,'node-dwell-fill');
   track.setAttribute('aria-hidden','true');
   fill.style.width=(100*(r.medianDays??0)/max)+'%';track.append(fill);
   bar.append(el('strong',days(r.medianDays)),track);
   const label=el('th',names[r.key]||r.key);label.scope='row';tr.append(label);
   const val=el('td');val.append(bar);tr.append(val);
   tr.append(el('td',days(r.p80Days)),el('td',r.sampleCount+' 班'),el('td',r.missingDepartureCount+' 班'));
   return tr;
  }));
 }
 return ({reload=false}={})=>{
  const [start,end]=readPeriod();if(!start||!end)return;
  const scope=readScope(),args={p_start:start,p_end:end,p_origin:scope.origin,p_operator:scope.operator,p_destination:scope.destination,p_query:scope.query};
  const key=JSON.stringify(args);
  if(!reload&&active===key)return;
  if(!reload&&loaded===key){clearTimeout(timer);serial++;active='';paint();note.textContent='';return;}
  clearTimeout(timer);const run=++serial;active=key;
  root.replaceChildren();note.textContent='正在读取节点耗时…';
  timer=setTimeout(async()=>{
   try{
    const data=await request(args);
    if(run!==serial)return;
    if(!Array.isArray(data))throw Error('Invalid node response');
    values=data.filter(r=>Object.hasOwn(names,r.key));loaded=key;paint();
    note.textContent=values.some(r=>r.sampleCount||r.missingDepartureCount)?'':'所选范围暂无节点实到、实发样本。';
   }catch(e){if(run===serial)note.textContent='节点统计暂不可用，可点「刷新」重试。';}
   finally{if(run===serial)active='';}
  },160);
 };
}
