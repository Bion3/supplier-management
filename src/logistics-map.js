import {stationSupplierPanel} from './map-station-suppliers.js';
import {stationNamesEn,mapTerms,corridorEnglish} from './logistics-map-locale.js';
import {regions} from './logistics-regions.js';
import {corridors,sharedRouteColor} from './logistics-corridors.js';
import {nodes,mapScope,findMapStations,readMapFilters} from './logistics-map-filters.js';
import {routeEdgePath,routeOverviewView,projectRoutePoint as project} from './logistics-route-path.js';
const $=id=>document.getElementById(id),svg=$('corridor-map'),NS='http://www.w3.org/2000/svg';
const initial=readMapFilters(new URLSearchParams(location.search));
let language='zh-CN',focusedStation=null,mapState='loading';
try{language=localStorage.getItem('eurasiago-ui-language')==='en'?'en':'zh-CN';}catch{}
const tr=value=>language==='en'?(mapTerms[value]||value):value;
const stationName=h=>language==='en'?(h.en||stationNamesEn[h.id]||h.label):h.label;
const cName=c=>language==='en'?corridorEnglish[c.id].name:c.name;
const cStatus=c=>language==='en'?corridorEnglish[c.id].status:c.status;
const cNote=c=>language==='en'?corridorEnglish[c.id].note:c.note;
const el=(tag,attrs={},parent=svg)=>{const n=document.createElementNS(NS,tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);parent.append(n);return n;};
const land=el('g'),lines=el('g'),markers=el('g');
let selected=initial.route,regionId=initial.region,view=routeOverviewView,stationFilter=null,stationFrame=null;
let scope=mapScope(selected,regionId);
const setView=v=>{view=v;svg.setAttribute('viewBox',v.join(' '));queueStations();};
function queueStations(){
 if(stationFrame!==null)return;
 stationFrame=requestAnimationFrame(()=>{stationFrame=null;renderStations();});
}
const path=coords=>coords.map((p,i)=>(i?'L':'M')+project(p).join(',')).join(' ');
const edgePaths=new WeakMap();
const modeDash={land:'none',sea:'2 6',road:'5 4',planned:'10 6'};
function draw(){
 scope=mapScope(selected,regionId,stationFilter);
 stationFilter=scope.focus;
 lines.replaceChildren();
 for(const edge of scope.edges){
  const chosen=edge.corridors.find(c=>String(c.id)===selected),shared=edge.corridors.length>1;
  const color=chosen?.color||(shared?sharedRouteColor:edge.corridors[0].color);
  if(!edgePaths.has(edge))edgePaths.set(edge,routeEdgePath(edge,nodes));
  const d=edgePaths.get(edge);
  el('path',{d,class:'route-base',stroke:color,'stroke-dasharray':modeDash[edge.kind],'aria-hidden':'true'},lines);
  el('path',{d,class:'route'+(shared?' shared-route':''),stroke:color,'stroke-width':'2',opacity:'.9','stroke-dasharray':modeDash[edge.kind],'data-corridor-edge':edge.corridors.map(c=>c.id).join(','),'data-route-kind':edge.kind},lines);
  const hit=el('path',{d,class:'route route-hit',stroke:'transparent','stroke-width':'13'},lines);
  const t=el('title',{},hit);t.textContent=edge.corridors.map(cName).join(' / ');
  const openEdge=()=>{if(chosen)select(chosen.id,{fit:true});else if(shared&&!stationFilter)showShared(edge);else select(edge.corridors[0].id,{fit:true});};
  hit.addEventListener('click',openEdge);
 }
 queueStations();
 $('node-count').textContent=language==='en'?scope.visibleStations.length+' stations · '+scope.edges.length+' segments':scope.visibleStations.length+' 个站点 · '+scope.edges.length+' 段线路';
 if(!scope.stationIds.length)$('node-count').textContent=tr('该区域没有此线路的站点');
}
function renderStations(){
 markers.replaceChildren();
 const rect=svg.getBoundingClientRect(),scale=Math.max(view[2]/Math.max(1,rect.width),view[3]/Math.max(1,rect.height));
 const font=12*scale,boxes=[];
 for(const id of scope.visibleStations){const h=nodes[id],[x,y]=project([h.lon,h.lat]);
 if(x<view[0]||x>view[0]+view[2]||y<view[1]||y>view[1]+view[3])continue;
 const dot=el('circle',{cx:x,cy:y,r:(stationFilter===id?5:3)*scale,class:stationFilter===id?'station station-selected':'station',tabindex:0,role:'button','aria-label':stationName(h)},markers);
 const title=el('title',{},dot);title.textContent=stationName(h);
 let tooltip;const reveal=()=>{tooltip?.remove();tooltip=el('text',{x:x+7*scale,y:y-8*scale,class:'station-label station-hover'},markers);tooltip.style.fontSize=font+'px';tooltip.textContent=stationName(h);};const hide=()=>tooltip?.remove();dot.addEventListener('pointerenter',reveal);dot.addEventListener('pointerleave',hide);dot.addEventListener('focus',reveal);dot.addEventListener('blur',hide);
 const activate=()=>locateStation(id);dot.addEventListener('click',activate);dot.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();activate();}});
 const width=[...stationName(h)].reduce((sum,ch)=>sum+(/[\u2e80-\uffff]/.test(ch)?font:font*.6),0),height=font*1.2;
 let box;
 // Only place names immediately next to their point. Never draw label leader lines.
 for(const [dx,dy] of [[7,-7],[7,15],[-7-width/scale,-7],[-7-width/scale,15]]){
 const candidate={x:x+dx*scale,y:y+dy*scale,w:width,h:height};
 if(candidate.x<view[0]||candidate.x+width>view[0]+view[2]||candidate.y-height<view[1]||candidate.y>view[1]+view[3])continue;
 if(!boxes.some(b=>candidate.x<b.x+b.w+3*scale&&candidate.x+width+3*scale>b.x&&candidate.y-height<b.y+3*scale&&candidate.y+3*scale>b.y-b.h)){box=candidate;break;}
 }
 if(!box)continue;
 boxes.push(box);
 const label=el('text',{x:box.x,y:box.y,class:'station-label'},markers);label.style.fontSize=font+'px';label.style.strokeWidth=2.8*scale+'px';label.textContent=stationName(h);
 }
}
function showStation(id){
 focusedStation=id;
 const h=nodes[id],detail=$('corridor-detail');detail.replaceChildren();
 const title=document.createElement('h2');title.textContent=stationName(h);detail.append(title,stationSupplierPanel(id,language));
 const related=corridors.filter(c=>c.segments.some(s=>s.nodes.includes(id)));
 if(related.length){
  const links=document.createElement('details');links.className='station-routes';
  const summary=document.createElement('summary');summary.textContent=tr('关联物流通道');links.append(summary);
  for(const c of related){const b=document.createElement('button');b.className='secondary station-route';b.textContent=cName(c);b.onclick=()=>select(c.id,{fit:true});links.append(b);}
  detail.append(links);
 }
}

function showShared(edge){
 focusedStation=null;
 const detail=$('corridor-detail');detail.replaceChildren();
 const title=document.createElement('h2');title.textContent=tr('共享路段');detail.append(title);
 const stations=document.createElement('p');stations.textContent=edge.nodes.map(id=>stationName(nodes[id])).join(' ↔ ');detail.append(stations);
 for(const c of edge.corridors){const b=document.createElement('button');b.className='secondary station-route';b.textContent=cName(c);b.onclick=()=>select(c.id,{fit:true});detail.append(b);}
}
function select(id,{fit=false}={}){
 if(fit){stationFilter=null;$('station-search').value='';}
 focusedStation=null;selected=String(id);$('corridor-filter').value=selected;
 document.querySelectorAll('.corridor-card').forEach(b=>b.setAttribute('aria-pressed',b.dataset.id===selected));
 const c=corridors.find(c=>String(c.id)===selected),detail=$('corridor-detail');detail.replaceChildren();
 const h=document.createElement('h2');h.textContent=c?cName(c):tr('欧亚物流通道');detail.append(h);
 const p=document.createElement('p');p.textContent=c?cStatus(c)+' · '+cNote(c):tr('全部线路统一显示：颜色区分通道，深灰表示共用路段。');detail.append(p);
 if(c){
  const ul=document.createElement('ul');for(const s of c.segments){const li=document.createElement('li');li.textContent=tr(({sea:'海运 / 渡轮',planned:'规划 / 建设铁路',road:'公路',land:'既有陆运'})[s.kind])+'：'+s.nodes.map(id=>stationName(nodes[id])).join(' → ');ul.append(li);}detail.append(ul);
  if(c.sources?.length){const heading=document.createElement('h3');heading.textContent=tr('查看线路来源');detail.append(heading);for(const source of c.sources){const a=document.createElement('a');a.textContent=source.label;a.href=source.url;a.target='_blank';a.rel='noopener noreferrer';a.className='corridor-source-link';detail.append(a);}}
 }
 draw();
 if(fit){
  if(c&&scope.stationIds.length)fitStations(scope.stationIds);
  else fitRegion();
  renderSearch();
 }
}
function fitStations(ids){
 const points=ids.map(id=>project([nodes[id].lon,nodes[id].lat]));
 const xs=points.map(p=>p[0]),ys=points.map(p=>p[1]),minX=Math.min(...xs),maxX=Math.max(...xs),minY=Math.min(...ys),maxY=Math.max(...ys);
 const local=selected==='17'||selected==='18'||ids.length===1;
 const w=Math.max(local?54:170,(maxX-minX)*1.3),h=Math.max(local?50:135,(maxY-minY)*1.38,w*.53);
 setView([(minX+maxX-w)/2,(minY+maxY-h)/2,w,h]);
}
function locateStation(id){
 stationFilter=id;draw();fitStations([id]);showStation(id);
 if(matchMedia('(max-width:1050px)').matches)$('corridor-detail').scrollIntoView({block:'nearest'});
}
function fitRegion(){
 if(regionId==='all'){setView(routeOverviewView);return;}
 const [w,e,n,s]=regions.find(r=>r.id===regionId).bounds,[x,y]=project([w,n]),[right,bottom]=project([e,s]);
 setView([x,y,right-x,bottom-y]);
}
function renderCards(){
$('corridor-filter').replaceChildren();const all=document.createElement('option');all.value='all';all.textContent=tr('当前全部收录通道');$('corridor-filter').append(all);$('corridor-cards').replaceChildren();
for(const c of corridors){const o=document.createElement('option');o.value=c.id;o.textContent=c.id+'. '+cName(c);$('corridor-filter').append(o);const b=document.createElement('button');b.className='corridor-card';b.dataset.id=c.id;b.style.setProperty('--route-color',c.color);b.setAttribute('aria-pressed','false');const strong=document.createElement('strong');strong.textContent=c.id+'  '+cName(c);const en=document.createElement('small');en.textContent=c.en;const status=document.createElement('small');status.textContent=cStatus(c);b.append(strong,en,status);b.onclick=()=>select(c.id,{fit:true});$('corridor-cards').append(b);}
}
$('corridor-filter').onchange=e=>select(e.target.value,{fit:true});
function regionView(id){
 regionId=id;$('map-region').value=id;stationFilter=null;select(selected);fitRegion();renderSearch();
}
$('map-region').onchange=e=>regionView(e.target.value);
$('full-view').onclick=()=>{
 regionId='all';$('map-region').value='all';$('station-browser').open=false;select('all',{fit:true});
};
$('caspian-view').onclick=()=>regionView('caspian');
function zoom(f){const w=Math.max(38,Math.min(1400,view[2]*f)),h=w*view[3]/view[2];setView([view[0]+(view[2]-w)/2,view[1]+(view[3]-h)/2,w,h]);}
$('zoom-in').onclick=()=>zoom(.8);$('zoom-out').onclick=()=>zoom(1.25);svg.addEventListener('wheel',e=>{e.preventDefault();zoom(e.deltaY>0?1.1:.9);},{passive:false});
let drag;svg.addEventListener('pointerdown',e=>{if(e.button!==0)return;drag={x:e.clientX,y:e.clientY,v:[...view]};if(!e.target.classList.contains('route')&&!e.target.classList.contains('station'))svg.setPointerCapture(e.pointerId);});svg.addEventListener('pointermove',e=>{if(!drag||Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<4)return;const r=svg.getBoundingClientRect(),scale=Math.max(view[2]/r.width,view[3]/r.height);setView([drag.v[0]-(e.clientX-drag.x)*scale,drag.v[1]-(e.clientY-drag.y)*scale,view[2],view[3]]);});svg.addEventListener('pointerup',()=>drag=null);svg.addEventListener('pointercancel',()=>drag=null);svg.addEventListener('pointerleave',()=>drag=null);
function renderSearch(){
 const query=$('station-search').value.trim(),results=$('station-results'),browser=$('station-browser');
 const matches=findMapStations(scope.stationIds,query);
 results.replaceChildren();
 if(!browser.open)return matches;
 if(!matches.length)results.textContent=tr('未找到匹配站点');
 for(const h of matches){
  const b=document.createElement('button');b.type='button';b.className='secondary';b.textContent=stationName(h);
  b.onclick=()=>{locateStation(h.id);browser.open=false;};
  results.append(b);
 }
 return matches;
}
$('station-browser').addEventListener('toggle',()=>{if($('station-browser').open)renderSearch();});
$('station-search').oninput=()=>{
 if(stationFilter){stationFilter=null;select(selected);}
 $('station-browser').open=true;renderSearch();
};
$('station-search').addEventListener('keydown',e=>{
 if(e.key!=='Enter')return;
 e.preventDefault();const [first]=findMapStations(scope.stationIds,e.target.value);
 if(first&&e.target.value.trim()){locateStation(first.id);$('station-browser').open=false;}
});
function refreshLanguage(){
 const focus=focusedStation;
 document.querySelectorAll('[data-map-text]').forEach(el=>el.textContent=tr(el.dataset.mapText));
 $('map-region').replaceChildren();for(const r of regions){const o=document.createElement('option');o.value=r.id;o.textContent=language==='en'?r.en:r.zh;$('map-region').append(o);}$('map-region').value=regionId;
 $('station-search').placeholder=language==='en'?'Baku, Hamburg, Kashgar…':'巴库、汉堡、喀什…';
 svg.setAttribute('aria-label',language==='en'?'Interactive Eurasian logistics map':'欧亚物流通道交互地图');
 $('zoom-in').setAttribute('aria-label',language==='en'?'Zoom in':'放大地图');$('zoom-out').setAttribute('aria-label',language==='en'?'Zoom out':'缩小地图');
 if(location.pathname==='/logistics-map.html')document.title=tr('物流通道地图')+' · Eurasiago CRM';
 renderCards();select(selected);if(focus)showStation(focus);renderSearch();renderMapStatus();
}
function renderMapStatus(){ $('map-status').textContent=tr(mapState==='loading'?'正在加载地理底图…':mapState==='ready'?'城市级通道示意 · 可通过通道卡片查看完整节点列表':'底图加载失败，线路与节点仍可查看，请刷新重试。')+' '+tr('区域点位仅供定位，未标注连线不代表已开通运输服务。'); }
window.addEventListener('ui-language-change',e=>{language=e.detail==='en'?'en':'zh-CN';refreshLanguage();});
window.addEventListener('storage',e=>{if(e.key==='eurasiago-ui-language'){language=e.newValue==='en'?'en':'zh-CN';refreshLanguage();}});
svg.setAttribute('viewBox',view.join(' '));
$('station-search').value=initial.query;
$('station-browser').open=!!initial.query;
refreshLanguage();
if(initial.region!=='all')fitRegion();
else if(initial.route!=='all'&&scope.stationIds.length)fitStations(scope.stationIds);
if(initial.query){
 const matches=renderSearch();
 if(matches.length===1){locateStation(matches[0].id);$('station-browser').open=false;}
}
new ResizeObserver(queueStations).observe(svg);
fetch('/src/logistics-world.geojson').then(r=>{if(!r.ok)throw Error();return r.json();}).then(data=>{for(const f of data.features){const g=f.geometry,polys=g.type==='Polygon'?[g.coordinates]:g.type==='MultiPolygon'?g.coordinates:[];el('path',{d:polys.flat().map(r=>path(r)+' Z').join(' '),class:'country'},land);}mapState='ready';renderMapStatus();}).catch(()=>{mapState='error';renderMapStatus();});
