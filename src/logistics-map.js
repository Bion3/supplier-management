import {stationNamesEn,mapTerms,corridorEnglish,normalizeSearch} from './logistics-map-locale.js';
import {regionalHubs,regions,nodeInRegion} from './logistics-regions.js';
import {hubs,routes} from './logistics-base-network.js';
import {extraHubs,corridors,corridorNodeIds} from './logistics-corridors.js';
const $=id=>document.getElementById(id),svg=$('corridor-map'),NS='http://www.w3.org/2000/svg';
const nodes=Object.fromEntries([...hubs,...extraHubs,...regionalHubs].map(h=>[h.id,h]));
let language='zh-CN',focusedStation=null,mapState='loading';
try{language=localStorage.getItem('eurasiago-ui-language')==='en'?'en':'zh-CN';}catch{}
const tr=value=>language==='en'?(mapTerms[value]||value):value;
const stationName=h=>language==='en'?(h.en||stationNamesEn[h.id]||h.label):h.label;
const cName=c=>language==='en'?corridorEnglish[c.id].name:c.name;
const cStatus=c=>language==='en'?corridorEnglish[c.id].status:c.status;
const cNote=c=>language==='en'?corridorEnglish[c.id].note:c.note;
const project=([lon,lat])=>[(lon+13)/149*1100,(65-lat)/55*610];
const el=(tag,attrs={},parent=svg)=>{const n=document.createElementNS(NS,tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);parent.append(n);return n;};
const land=el('g'),lines=el('g'),markers=el('g');
let selected='all',view=[200,130,700,450];
const setView=v=>{view=v;svg.setAttribute('viewBox',v.join(' '));renderStations();};
const path=coords=>coords.map((p,i)=>(i?'L':'M')+project(p).join(',')).join(' ');
function draw(){
 lines.replaceChildren();markers.replaceChildren();
 if($('base-network').checked)for(const r of routes){const a=nodes[r.points[0]],b=nodes[r.points.at(-1)];if(a&&b)el('path',{d:path([[a.lon,a.lat],...(r.via||[]),[b.lon,b.lat]]),class:'route',stroke:'#a6b7bc','stroke-width':1.5,opacity:.65},lines);}
 const visible=new Set(corridorNodeIds(selected));
 for(const c of corridors){const active=selected==='all'||selected===String(c.id);for(const s of c.segments){const line=el('path',{d:path(s.nodes.map(id=>[nodes[id].lon,nodes[id].lat])),class:'route',stroke:c.color,'stroke-width':active?3:1.5,opacity:active?.9:.12,'stroke-dasharray':s.kind==='sea'?'2 6':s.kind==='planned'?'9 6':'none'},lines);const t=el('title',{},line);t.textContent=cName(c)+' · '+cStatus(c);line.addEventListener('click',()=>select(c.id));if(active)s.nodes.forEach(id=>visible.add(id));}}
 if($('base-network').checked&&selected==='all')hubs.forEach(h=>visible.add(h.id));
 regionalHubs.forEach(h=>visible.add(h.id));
 const filtered=[...visible].filter(id=>nodeInRegion(nodes[id],$('map-region').value||'all'));
 renderStations(filtered);
 $('node-count').textContent=language==='en'?`${filtered.length} nodes · Click a node for related corridors`:`当前 ${filtered.length} 个点位 · 点击圆点查看关联通道`;
}
let visibleStationIds=[];
function renderStations(ids=visibleStationIds){
 visibleStationIds=ids;markers.replaceChildren();
 const rect=svg.getBoundingClientRect(),scale=Math.max(view[2]/Math.max(1,rect.width),view[3]/Math.max(1,rect.height));
 const font=11*scale,boxes=[];
 for(const id of ids){const h=nodes[id],[x,y]=project([h.lon,h.lat]);
 if(x<view[0]||x>view[0]+view[2]||y<view[1]||y>view[1]+view[3])continue;
 const dot=el('circle',{cx:x,cy:y,r:3*scale,class:'station',tabindex:0,role:'button','aria-label':stationName(h)},markers);
 const title=el('title',{},dot);title.textContent=stationName(h);
 let tooltip;const reveal=()=>{tooltip?.remove();tooltip=el('text',{x:x+7*scale,y:y-8*scale,class:'station-label station-hover'},markers);tooltip.style.fontSize=font+'px';tooltip.textContent=stationName(h);};const hide=()=>tooltip?.remove();dot.addEventListener('pointerenter',reveal);dot.addEventListener('pointerleave',hide);dot.addEventListener('focus',reveal);dot.addEventListener('blur',hide);
 const activate=()=>showStation(id);dot.addEventListener('click',activate);dot.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();activate();}});
 if(x<view[0]||x>view[0]+view[2]||y<view[1]||y>view[1]+view[3])continue;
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
 const label=el('text',{x:box.x,y:box.y,class:'station-label'},markers);label.style.fontSize=font+'px';label.style.strokeWidth=2.5*scale+'px';label.textContent=stationName(h);
 }
}
function showStation(id){focusedStation=id;const h=nodes[id],detail=$('corridor-detail');detail.replaceChildren();const title=document.createElement('h2');title.textContent=stationName(h);detail.append(title);const related=corridors.filter(c=>c.segments.some(s=>s.nodes.includes(id)));const p=document.createElement('p');p.textContent=tr(related.length?'关联物流通道':h.reference?'区域参考节点，尚未关联通道':'官网欧亚网络站点');detail.append(p);for(const c of related){const b=document.createElement('button');b.className='secondary station-route';b.textContent=cName(c);b.onclick=()=>select(c.id);detail.append(b);}}

function select(id){focusedStation=null;selected=String(id);$('corridor-filter').value=selected;document.querySelectorAll('.corridor-card').forEach(b=>b.setAttribute('aria-pressed',b.dataset.id===selected));const c=corridors.find(c=>String(c.id)===selected),detail=$('corridor-detail');detail.replaceChildren();const h=document.createElement('h2');h.textContent=c?cName(c):tr('里海周边物流通道');detail.append(h);const p=document.createElement('p');p.textContent=c?cStatus(c)+' · '+cNote(c):tr('选择通道查看节点与运输方式。灰色线路保留官网欧亚网络，彩色线路为附件中的九条通道。');detail.append(p);if(c){const ul=document.createElement('ul');for(const s of c.segments){const li=document.createElement('li');li.textContent=tr(({sea:'海运 / 渡轮',planned:'规划 / 建设铁路',road:'公路',land:'既有陆运'})[s.kind])+'：'+s.nodes.map(id=>stationName(nodes[id])).join(' → ');ul.append(li);}detail.append(ul);}draw();}
function renderCards(){
$('corridor-filter').replaceChildren();const all=document.createElement('option');all.value='all';all.textContent=tr('全部九条通道');$('corridor-filter').append(all);$('corridor-cards').replaceChildren();
for(const c of corridors){const o=document.createElement('option');o.value=c.id;o.textContent=c.id+'. '+cName(c);$('corridor-filter').append(o);const b=document.createElement('button');b.className='corridor-card';b.dataset.id=c.id;b.style.setProperty('--route-color',c.color);b.setAttribute('aria-pressed','false');const strong=document.createElement('strong');strong.textContent=c.id+'  '+cName(c);const en=document.createElement('small');en.textContent=c.en;const status=document.createElement('small');status.textContent=cStatus(c);b.append(strong,en,status);b.onclick=()=>select(c.id);$('corridor-cards').append(b);}
}
$('corridor-filter').onchange=e=>select(e.target.value);$('base-network').onchange=draw;
function regionView(id){const region=regions.find(r=>r.id===id);const [w,e,n,s]=region.bounds,[x,y]=project([w,n]),[right,bottom]=project([e,s]);$('map-region').value=id;setView([x,y,right-x,bottom-y]);draw();$('station-search').dispatchEvent(new Event('input'));}
$('map-region').onchange=e=>regionView(e.target.value);$('full-view').onclick=()=>regionView('all');$('caspian-view').onclick=()=>regionView('caspian');
function zoom(f){const w=Math.max(160,Math.min(1400,view[2]*f)),h=w*view[3]/view[2];setView([view[0]+(view[2]-w)/2,view[1]+(view[3]-h)/2,w,h]);}
$('zoom-in').onclick=()=>zoom(.8);$('zoom-out').onclick=()=>zoom(1.25);svg.addEventListener('wheel',e=>{e.preventDefault();zoom(e.deltaY>0?1.1:.9);},{passive:false});
let drag;svg.addEventListener('pointerdown',e=>{if(e.button!==0)return;drag={x:e.clientX,y:e.clientY,v:[...view]};if(!e.target.classList.contains('route')&&!e.target.classList.contains('station'))svg.setPointerCapture(e.pointerId);});svg.addEventListener('pointermove',e=>{if(!drag||Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<4)return;const r=svg.getBoundingClientRect(),scale=Math.max(view[2]/r.width,view[3]/r.height);setView([drag.v[0]-(e.clientX-drag.x)*scale,drag.v[1]-(e.clientY-drag.y)*scale,view[2],view[3]]);});svg.addEventListener('pointerup',()=>drag=null);svg.addEventListener('pointercancel',()=>drag=null);svg.addEventListener('pointerleave',()=>drag=null);
$('station-search').oninput=e=>{const q=normalizeSearch(e.target.value.trim()),results=$('station-results');results.replaceChildren();if(q)results.closest('details').open=true;const matches=Object.values(nodes).filter(h=>nodeInRegion(h,$('map-region').value||'all')).filter(h=>normalizeSearch(h.label+' '+h.id+' '+(h.en||stationNamesEn[h.id]||'')).includes(q));if(!matches.length)results.textContent=tr('未找到匹配站点');for(const h of matches){const b=document.createElement('button');b.className='secondary';b.textContent=stationName(h);b.onclick=()=>{const [x,y]=project([h.lon,h.lat]);setView([x-160,y-110,320,220]);const circle=el('circle',{cx:x,cy:y,r:6,fill:'none',stroke:'#d62b42','stroke-width':2},markers);const title=el('title',{},circle);title.textContent=stationName(h);showStation(h.id);};results.append(b);}};
function refreshLanguage(){
 const focus=focusedStation;
 document.querySelectorAll('[data-map-text]').forEach(el=>el.textContent=tr(el.dataset.mapText));
 const region=$('map-region').value||'all';$('map-region').replaceChildren();for(const r of regions){const o=document.createElement('option');o.value=r.id;o.textContent=language==='en'?r.en:r.zh;$('map-region').append(o);}$('map-region').value=region;
 $('station-search').placeholder=language==='en'?'Baku, Hamburg, Kashgar…':'巴库、汉堡、喀什…';
 svg.setAttribute('aria-label',language==='en'?'Interactive Eurasian logistics map':'欧亚物流通道交互地图');
 $('zoom-in').setAttribute('aria-label',language==='en'?'Zoom in':'放大地图');$('zoom-out').setAttribute('aria-label',language==='en'?'Zoom out':'缩小地图');
 document.title=tr('物流通道地图')+' · Eurasiago CRM';
 renderCards();select(selected);if(focus)showStation(focus);$('station-search').dispatchEvent(new Event('input'));renderMapStatus();
}
function renderMapStatus(){ $('map-status').textContent=tr(mapState==='loading'?'正在加载地理底图…':mapState==='ready'?'城市级通道示意 · 可通过通道卡片查看完整节点列表':'底图加载失败，线路与节点仍可查看，请刷新重试。')+' '+tr('区域点位仅供定位，未标注连线不代表已开通运输服务。'); }
window.addEventListener('ui-language-change',e=>{language=e.detail==='en'?'en':'zh-CN';refreshLanguage();});
window.addEventListener('storage',e=>{if(e.key==='eurasiago-ui-language'){language=e.newValue==='en'?'en':'zh-CN';refreshLanguage();}});
refreshLanguage();
new ResizeObserver(()=>renderStations()).observe(svg);
fetch('/src/logistics-world.geojson').then(r=>{if(!r.ok)throw Error();return r.json();}).then(data=>{for(const f of data.features){const g=f.geometry,polys=g.type==='Polygon'?[g.coordinates]:g.type==='MultiPolygon'?g.coordinates:[];el('path',{d:polys.flat().map(r=>path(r)+' Z').join(' '),class:'country'},land);}mapState='ready';renderMapStatus();}).catch(()=>{mapState='error';renderMapStatus();});
