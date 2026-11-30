import {hubs,routes} from './logistics-base-network.js';
import {extraHubs,corridors,corridorNodeIds} from './logistics-corridors.js';
const $=id=>document.getElementById(id),svg=$('corridor-map'),NS='http://www.w3.org/2000/svg';
const nodes=Object.fromEntries([...hubs,...extraHubs].map(h=>[h.id,h]));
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
 for(const c of corridors){const active=selected==='all'||selected===String(c.id);for(const s of c.segments){const line=el('path',{d:path(s.nodes.map(id=>[nodes[id].lon,nodes[id].lat])),class:'route',stroke:c.color,'stroke-width':active?3:1.5,opacity:active?.9:.12,'stroke-dasharray':s.kind==='sea'?'2 6':s.kind==='planned'?'9 6':'none'},lines);const t=el('title',{},line);t.textContent=c.name+' · '+c.status;line.addEventListener('click',()=>select(c.id));if(active)s.nodes.forEach(id=>visible.add(id));}}
 if($('base-network').checked&&selected==='all')hubs.forEach(h=>visible.add(h.id));
 renderStations([...visible]);
 $('node-count').textContent=`当前 ${visible.size} 个点位 · 点击圆点查看关联通道`;
}
let visibleStationIds=[];
function renderStations(ids=visibleStationIds){
 visibleStationIds=ids;markers.replaceChildren();
 const rect=svg.getBoundingClientRect(),scale=Math.max(view[2]/Math.max(1,rect.width),view[3]/Math.max(1,rect.height));
 const font=11*scale,boxes=[];
 for(const id of ids){const h=nodes[id],[x,y]=project([h.lon,h.lat]);
 const dot=el('circle',{cx:x,cy:y,r:3*scale,class:'station',tabindex:0,role:'button','aria-label':h.label},markers);
 const title=el('title',{},dot);title.textContent=h.label;
 const activate=()=>showStation(id);dot.addEventListener('click',activate);dot.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();activate();}});
 if(x<view[0]||x>view[0]+view[2]||y<view[1]||y>view[1]+view[3])continue;
 const width=[...h.label].reduce((sum,ch)=>sum+(/[\u2e80-\uffff]/.test(ch)?font:font*.6),0),height=font*1.2;
 let box;
 // Keep every name; move nearby labels away from each other and connect them to the exact point.
 for(let ring=0;ring<16&&!box;ring++)for(const [dx,dy] of [[7, -7-ring*15],[7,12+ring*15],[-7-width/scale,-7-ring*15],[-7-width/scale,12+ring*15]]){
 const candidate={x:Math.max(view[0]+3*scale,Math.min(x+dx*scale,view[0]+view[2]-width-3*scale)),y:Math.max(view[1]+height,Math.min(y+dy*scale,view[1]+view[3]-3*scale)),w:width,h:height};
 if(!boxes.some(b=>candidate.x<b.x+b.w+3*scale&&candidate.x+candidate.w+3*scale>b.x&&candidate.y-height<b.y+3*scale&&candidate.y+3*scale>b.y-b.h)){box=candidate;break;}}
 box??={x:x+7*scale,y:y-7*scale,w:width,h:height};boxes.push(box);
 el('path',{d:`M${x},${y} L${Math.max(box.x,Math.min(x,box.x+box.w))},${box.y-font*.4}`,stroke:'#7b929a','stroke-width':.6,fill:'none','vector-effect':'non-scaling-stroke','pointer-events':'none'},markers);
 const label=el('text',{x:box.x,y:box.y,class:'station-label'},markers);label.style.fontSize=font+'px';label.style.strokeWidth=2.5*scale+'px';label.textContent=h.label;
 }
}
function showStation(id){const h=nodes[id],detail=$('corridor-detail');detail.replaceChildren();const title=document.createElement('h2');title.textContent=h.label;detail.append(title);const related=corridors.filter(c=>c.segments.some(s=>s.nodes.includes(id)));const p=document.createElement('p');p.textContent=related.length?'关联物流通道':'官网欧亚网络站点';detail.append(p);for(const c of related){const b=document.createElement('button');b.className='secondary station-route';b.textContent=c.name;b.onclick=()=>select(c.id);detail.append(b);}}

function select(id){selected=String(id);$('corridor-filter').value=selected;document.querySelectorAll('.corridor-card').forEach(b=>b.setAttribute('aria-pressed',b.dataset.id===selected));const c=corridors.find(c=>String(c.id)===selected),detail=$('corridor-detail');detail.replaceChildren();const h=document.createElement('h2');h.textContent=c?c.name:'里海周边物流通道';detail.append(h);const p=document.createElement('p');p.textContent=c?c.status+'。'+c.note:'选择通道查看节点与运输方式。灰色线路保留官网欧亚网络，彩色线路为附件中的九条通道。';detail.append(p);if(c){const ul=document.createElement('ul');for(const s of c.segments){const li=document.createElement('li');li.textContent=({sea:'海运 / 渡轮',planned:'规划 / 建设铁路',road:'公路',land:'既有陆运'})[s.kind]+'：'+s.nodes.map(id=>nodes[id].label).join(' → ');ul.append(li);}detail.append(ul);}draw();}
for(const c of corridors){const o=document.createElement('option');o.value=c.id;o.textContent=c.id+'. '+c.name;$('corridor-filter').append(o);const b=document.createElement('button');b.className='corridor-card';b.dataset.id=c.id;b.style.setProperty('--route-color',c.color);b.setAttribute('aria-pressed','false');const strong=document.createElement('strong');strong.textContent=c.id+'  '+c.name;const en=document.createElement('small');en.textContent=c.en;const status=document.createElement('small');status.textContent=c.status;b.append(strong,en,status);b.onclick=()=>select(c.id);$('corridor-cards').append(b);}
$('corridor-filter').onchange=e=>select(e.target.value);$('base-network').onchange=draw;
$('full-view').onclick=()=>setView([0,0,1100,610]);$('caspian-view').onclick=()=>setView([200,130,700,450]);
function zoom(f){const w=Math.max(160,Math.min(1400,view[2]*f)),h=w*view[3]/view[2];setView([view[0]+(view[2]-w)/2,view[1]+(view[3]-h)/2,w,h]);}
$('zoom-in').onclick=()=>zoom(.8);$('zoom-out').onclick=()=>zoom(1.25);svg.addEventListener('wheel',e=>{e.preventDefault();zoom(e.deltaY>0?1.1:.9);},{passive:false});
let drag;svg.addEventListener('pointerdown',e=>{if(e.button!==0)return;drag={x:e.clientX,y:e.clientY,v:[...view]};if(!e.target.classList.contains('route')&&!e.target.classList.contains('station'))svg.setPointerCapture(e.pointerId);});svg.addEventListener('pointermove',e=>{if(!drag||Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<4)return;const r=svg.getBoundingClientRect(),scale=Math.max(view[2]/r.width,view[3]/r.height);setView([drag.v[0]-(e.clientX-drag.x)*scale,drag.v[1]-(e.clientY-drag.y)*scale,view[2],view[3]]);});svg.addEventListener('pointerup',()=>drag=null);svg.addEventListener('pointercancel',()=>drag=null);svg.addEventListener('pointerleave',()=>drag=null);
$('station-search').oninput=e=>{const q=e.target.value.trim().toLowerCase(),results=$('station-results');results.replaceChildren();if(!q)return;const matches=Object.values(nodes).filter(h=>(h.label+' '+h.id).toLowerCase().includes(q)).slice(0,10);if(!matches.length)results.textContent='未找到匹配站点';for(const h of matches){const b=document.createElement('button');b.className='secondary';b.textContent=h.label;b.onclick=()=>{const [x,y]=project([h.lon,h.lat]);setView([x-160,y-110,320,220]);const circle=el('circle',{cx:x,cy:y,r:6,fill:'none',stroke:'#d62b42','stroke-width':2},markers);const title=el('title',{},circle);title.textContent=h.label;showStation(h.id);};results.append(b);}};
select('all');
new ResizeObserver(()=>renderStations()).observe(svg);
fetch('/src/logistics-world.geojson').then(r=>{if(!r.ok)throw Error();return r.json();}).then(data=>{for(const f of data.features){const g=f.geometry,polys=g.type==='Polygon'?[g.coordinates]:g.type==='MultiPolygon'?g.coordinates:[];el('path',{d:polys.flat().map(r=>path(r)+' Z').join(' '),class:'country'},land);}$('map-status').textContent='城市级通道示意 · 可通过通道卡片查看完整节点列表';}).catch(()=>{$('map-status').textContent='底图加载失败，线路与节点仍可查看，请刷新重试。';});
