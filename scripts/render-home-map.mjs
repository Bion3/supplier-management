import {readFileSync} from 'node:fs';
import {sharedRouteColor} from '../src/logistics-corridors.js';
import {nodes,mapScope} from '../src/logistics-map-filters.js';
import {routeEdgePath,routeOverviewView as bounds,projectRoutePoint as project} from '../src/logistics-route-path.js';
const encode=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const at=id=>{
 const station=nodes[id];
 if(!station)throw Error('Unknown homepage map station '+id);
 return project([station.lon,station.lat]);
};
const pointString=coords=>coords.map(Math.round).join(',');
const path=points=>points.map((point,i)=>(i?'L':'M')+pointString(point)).join('');
function distanceSquared([x,y],[ax,ay],[bx,by]){
 const dx=bx-ax,dy=by-ay,d=dx*dx+dy*dy,t=d?Math.max(0,Math.min(1,((x-ax)*dx+(y-ay)*dy)/d)):0;
 return (x-ax-t*dx)**2+(y-ay-t*dy)**2;
}
function simplify(points,tolerance=3.7){
 const keep=new Set([0,points.length-1]),pending=[[0,points.length-1]];
 while(pending.length){
  const [from,to]=pending.pop();let match=-1,largest=tolerance*tolerance;
  for(let i=from+1;i<to;i++){
   const distance=distanceSquared(points[i],points[from],points[to]);
   if(distance>largest){largest=distance;match=i;}
  }
  if(match!==-1){keep.add(match);pending.push([from,match],[match,to]);}
 }
 return [...keep].sort((a,b)=>a-b).map(i=>points[i]);
}
function within(points){
 const [x,y,w,h]=bounds;
 return points.some(p=>p[0]>=x&&p[0]<=x+w&&p[1]>=y&&p[1]<=y+h)||
  (points.some(p=>p[0]<x+w)&&points.some(p=>p[0]>x)&&points.some(p=>p[1]<y+h)&&points.some(p=>p[1]>y));
}
function basemap(){
 const {features}=JSON.parse(readFileSync(new URL('../src/logistics-world.geojson',import.meta.url),'utf8'));
 const outlines=[];
 for(const {geometry} of features){
  const polygons=geometry.type==='Polygon'?[geometry.coordinates]:geometry.type==='MultiPolygon'?geometry.coordinates:[];
  for(const polygon of polygons){
   const points=polygon[0]?.map(project)||[];
   if(points.length<4||!within(points))continue;
   const reduced=simplify(points);
   if(reduced.length>=4)outlines.push(path(reduced)+'Z');
  }
 }
 return outlines.join('');
}
const markers=[
 ['duisburg','杜伊斯堡','Duisburg',8,17,'start'],
 ['warsaw','华沙','Warsaw',5,-9,'start'],
 ['moscow','莫斯科','Moscow',9,15,'start'],
 ['istanbul','伊斯坦布尔','Istanbul',-9,19,'end'],
 ['baku','巴库','Baku',9,13,'start'],
 ['tehran','德黑兰','Tehran',-10,18,'end'],
 ['almaty','阿拉木图','Almaty',0,-11,'middle'],
 ['xian','西安','Xi’an',10,2,'start'],
 ['vientiane','万象','Vientiane',-10,-6,'end'],
 ['hamburg','汉堡','Hamburg',-8,-7,'end','secondary'],
 ['mala','马拉舍维奇','Małaszewicze',10,23,'start','secondary'],
 ['brest','布列斯特','Brest',0,0,'middle','dot'],
 ['milan','米兰','Milan',-9,10,'end','secondary'],
 ['budapest','布达佩斯','Budapest',8,23,'start','secondary'],
 ['yekaterinburg','叶卡捷琳堡','Yekaterinburg',10,7,'start','secondary'],
 ['aktau','阿克套','Aktau',8,-10,'start','secondary'],
 ['tashkent','塔什干','Tashkent',8,29,'start','secondary'],
 ['khorgos','霍尔果斯','Khorgos',9,22,'start','secondary'],
 ['manzhouli','满洲里','Manzhouli',-9,-9,'end','secondary'],
 ['wuhan','武汉','Wuhan',8,14,'start','secondary'],
 ['shanghai','上海','Shanghai',8,-9,'start','secondary'],
 ['shenzhen','深圳','Shenzhen',10,14,'start','secondary'],
 ['kunming','昆明','Kunming',-8,-7,'end','secondary'],
 ['guiyang','贵阳','Guiyang',2,-9,'middle','secondary'],
 ['huaihua','怀化','Huaihua',0,0,'middle','dot'],
 ['zhuzhou','株洲','Zhuzhou',0,0,'middle','dot'],
 ['hanoi','河内','Hanoi',0,0,'middle','dot'],
];
function renderMarker([id,zh,en,dx,dy,anchor,level='primary']){
 const [x,y]=at(id).map(value=>Number(value.toFixed(1)));
 const label=(lang,name)=>'<text class="hub-map-'+lang+'" x="'+(x+dx)+'" y="'+(y+dy)+'" text-anchor="'+anchor+'">'+encode(name)+'</text>';
 const dot='<circle class="hub-map-station" cx="'+x+'" cy="'+y+'" r="'+(level==='primary'?4.4:2.75)+'"/>';
 const names=level==='dot'?'':label('zh',zh)+label('en',en);
 return '<g class="hub-map-point hub-map-point-'+level+'" data-map-station="'+id+'"><title>'+encode(zh+' / '+en)+'</title>'+dot+names+'</g>';
}
let svg;
export function renderHomeMap(source){
 const marker='<!-- hub:overview-map -->';
 if(!source.includes(marker))return source;
 if(!svg){
  const lanesByStyle=new Map();
  const {edges}=mapScope();
  for(const edge of edges){
   const shared=edge.corridors.length>1;
   const color=shared?sharedRouteColor:edge.corridors[0].color;
   if(!/^#[a-f0-9]{6}$/i.test(color)||!['land','sea','planned'].includes(edge.kind))throw Error('Invalid overview route');
   const key=[edge.kind,color,shared?' hub-map-shared':''].join('|');
   lanesByStyle.set(key,(lanesByStyle.get(key)||'')+routeEdgePath(edge,nodes));
  }
  const lanes=[...lanesByStyle].map(([key,data])=>{
   const [kind,color,shared]=key.split('|');
   const layer='<path class="hub-map-route hub-map-route-'+kind+shared+'" stroke="'+color+'" d="'+data+'"/>';
   if(kind!=='land')return layer;
   return '<path class="hub-map-route-base" stroke="'+color+'" d="'+data+'"/>'+layer;
  }).join('');
  const featuredIds=new Set(markers.map(([id])=>id));
  const junctions=[...new Set(edges.flatMap(edge=>edge.nodes))]
   .filter(id=>!featuredIds.has(id))
   .map(id=>'M'+at(id).map(value=>Number(value.toFixed(1))).join(',')+'h0').join('');
  svg='<svg id="hub-overview-map" viewBox="'+bounds.join(' ')+'" role="img" aria-labelledby="hub-map-title hub-map-caption" data-no-translate xmlns="http://www.w3.org/2000/svg">'+
   '<path class="hub-map-land" d="'+basemap()+'"/>'+lanes+'<path class="hub-map-junctions" d="'+junctions+'"/>'+markers.map(renderMarker).join('')+'</svg>';
  if(Buffer.byteLength(svg)>36*1024)throw Error('Homepage map exceeds its 36 KiB inline budget.');
 }
 return source.replace(marker,svg);
}
