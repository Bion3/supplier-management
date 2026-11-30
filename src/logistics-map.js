import {hubs,routes} from './logistics-base-network.js';
import {extraHubs,corridors} from './logistics-corridors.js';
const $=id=>document.getElementById(id),svg=$('corridor-map'),NS='http://www.w3.org/2000/svg';
const nodes=Object.fromEntries([...hubs,...extraHubs].map(h=>[h.id,h]));
const project=([lon,lat])=>[(lon+13)/149*1100,(65-lat)/55*610];
const el=(tag,attrs={},parent=svg)=>{const n=document.createElementNS(NS,tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);parent.append(n);return n;};
const land=el('g'),lines=el('g'),markers=el('g');
let selected='all',view=[200,130,700,450];
const setView=v=>{view=v;svg.setAttribute('viewBox',v.join(' '));};
const path=coords=>coords.map((p,i)=>(i?'L':'M')+project(p).join(',')).join(' ');
function draw(){
 lines.replaceChildren();markers.replaceChildren();
 if($('base-network').checked)for(const r of routes){const a=nodes[r.points[0]],b=nodes[r.points.at(-1)];if(a&&b)el('path',{d:path([[a.lon,a.lat],...(r.via||[]),[b.lon,b.lat]]),class:'route',stroke:'#a6b7bc','stroke-width':1.5,opacity:.65},lines);}
 const visible=new Set();
 for(const c of corridors){const active=selected==='all'||selected===String(c.id);for(const s of c.segments){const line=el('path',{d:path(s.nodes.map(id=>[nodes[id].lon,nodes[id].lat])),class:'route',stroke:c.color,'stroke-width':active?3:1.5,opacity:active?.9:.12,'stroke-dasharray':s.kind==='sea'?'2 6':s.kind==='planned'?'9 6':'none'},lines);const t=el('title',{},line);t.textContent=c.name+' · '+c.status;line.addEventListener('click',()=>select(c.id));if(active)s.nodes.forEach(id=>visible.add(id));}}
 if(selected==='all')visible.clear();
 const defaultNodes=['xian','khorgos','almaty','aktau','baku','tbilisi','istanbul','moscow','tehran','tashkent','kashgar','mumbai','gwadar','abbas','hamburg','duisburg'];
 for(const id of visible.size?visible:defaultNodes){const h=nodes[id],[x,y]=project([h.lon,h.lat]);el('circle',{cx:x,cy:y,r:2.7,class:'station'},markers);const t=el('text',{x:x+5,y:y-5,class:'station-label'},markers);t.textContent=h.label;}
}
function select(id){selected=String(id);$('corridor-filter').value=selected;document.querySelectorAll('.corridor-card').forEach(b=>b.setAttribute('aria-pressed',b.dataset.id===selected));const c=corridors.find(c=>String(c.id)===selected),detail=$('corridor-detail');detail.replaceChildren();const h=document.createElement('h2');h.textContent=c?c.name:'里海周边物流通道';detail.append(h);const p=document.createElement('p');p.textContent=c?c.status+'。'+c.note:'选择通道查看节点与运输方式。灰色线路保留官网欧亚网络，彩色线路为附件中的九条通道。';detail.append(p);if(c){const ul=document.createElement('ul');for(const s of c.segments){const li=document.createElement('li');li.textContent=({sea:'海运 / 渡轮',planned:'规划 / 建设铁路',road:'公路',land:'既有陆运'})[s.kind]+'：'+s.nodes.map(id=>nodes[id].label).join(' → ');ul.append(li);}detail.append(ul);}draw();}
for(const c of corridors){const o=document.createElement('option');o.value=c.id;o.textContent=c.id+'. '+c.name;$('corridor-filter').append(o);const b=document.createElement('button');b.className='corridor-card';b.dataset.id=c.id;b.style.setProperty('--route-color',c.color);b.setAttribute('aria-pressed','false');const strong=document.createElement('strong');strong.textContent=c.id+'  '+c.name;const en=document.createElement('small');en.textContent=c.en;const status=document.createElement('small');status.textContent=c.status;b.append(strong,en,status);b.onclick=()=>select(c.id);$('corridor-cards').append(b);}
$('corridor-filter').onchange=e=>select(e.target.value);$('base-network').onchange=draw;
$('full-view').onclick=()=>setView([0,0,1100,610]);$('caspian-view').onclick=()=>setView([200,130,700,450]);
function zoom(f){const w=Math.max(160,Math.min(1400,view[2]*f)),h=w*view[3]/view[2];setView([view[0]+(view[2]-w)/2,view[1]+(view[3]-h)/2,w,h]);}
$('zoom-in').onclick=()=>zoom(.8);$('zoom-out').onclick=()=>zoom(1.25);svg.addEventListener('wheel',e=>{e.preventDefault();zoom(e.deltaY>0?1.1:.9);},{passive:false});
let drag;svg.addEventListener('pointerdown',e=>{if(e.button!==0)return;drag={x:e.clientX,y:e.clientY,v:[...view]};if(!e.target.classList.contains('route'))svg.setPointerCapture(e.pointerId);});svg.addEventListener('pointermove',e=>{if(!drag)return;const r=svg.getBoundingClientRect(),scale=Math.max(view[2]/r.width,view[3]/r.height);setView([drag.v[0]-(e.clientX-drag.x)*scale,drag.v[1]-(e.clientY-drag.y)*scale,view[2],view[3]]);});svg.addEventListener('pointerup',()=>drag=null);svg.addEventListener('pointercancel',()=>drag=null);svg.addEventListener('pointerleave',()=>drag=null);
$('station-search').oninput=e=>{const q=e.target.value.trim().toLowerCase(),results=$('station-results');results.replaceChildren();if(!q)return;const matches=Object.values(nodes).filter(h=>(h.label+' '+h.id).toLowerCase().includes(q)).slice(0,10);if(!matches.length)results.textContent='未找到匹配站点';for(const h of matches){const b=document.createElement('button');b.className='secondary';b.textContent=h.label;b.onclick=()=>{const [x,y]=project([h.lon,h.lat]);setView([x-160,y-110,320,220]);const circle=el('circle',{cx:x,cy:y,r:6,fill:'none',stroke:'#d62b42','stroke-width':2},markers);const title=el('title',{},circle);title.textContent=h.label;};results.append(b);}};
select('all');
fetch('/src/logistics-world.geojson').then(r=>{if(!r.ok)throw Error();return r.json();}).then(data=>{for(const f of data.features){const g=f.geometry,polys=g.type==='Polygon'?[g.coordinates]:g.type==='MultiPolygon'?g.coordinates:[];el('path',{d:polys.flat().map(r=>path(r)+' Z').join(' '),class:'country'},land);}$('map-status').textContent='城市级通道示意 · 可通过通道卡片查看完整节点列表';}).catch(()=>{$('map-status').textContent='底图加载失败，线路与节点仍可查看，请刷新重试。';});
