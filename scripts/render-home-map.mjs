import {readFileSync} from 'node:fs';
import {hubs,routes} from '../src/logistics-base-network.js';
import {corridors,extraHubs,corridorEdges,sharedRouteColor} from '../src/logistics-corridors.js';

import {regionalHubs} from '../src/logistics-regions.js';

const bounds=[52,84,970,472];
const project=([lon,lat])=>[(lon+13)/149*1100,(65-lat)/55*610];
const encode=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const stations=new Map([...hubs,...extraHubs,...regionalHubs].map(place=>[place.id,place]));
const at=id=>{
 const station=stations.get(id);
 if(!station)throw Error('Unknown homepage map station '+id);
 return project([station.lon,station.lat]);
};
const pointString=coords=>coords.map(Math.round).join(',');
const path=points=>points.map((point,i)=>(i?'L':'M')+pointString(point)).join('');
function distanceSquared([x,y],[ax,ay],[bx,by]){
 const dx=bx-ax,dy=by-ay,d=dx*dx+dy*dy,t=d?Math.max(0,Math.min(1,((x-ax)*dx+(y-ay)*dy)/d)):0;
 return (x-ax-t*dx)**2+(y-ay-t*dy)**2;
}
function simplify(points,tolerance=2.3){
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
 ['duisburg','杜伊斯堡','Duisburg',10,20,'start'],
 ['warsaw','华沙','Warsaw',6,-13,'start'],
 ['moscow','莫斯科','Moscow',12,19,'start'],
 ['istanbul','伊斯坦布尔','Istanbul',-11,25,'end'],
 ['baku','巴库','Baku',12,16,'start'],
 ['tehran','德黑兰','Tehran',-13,25,'end'],
 ['almaty','阿拉木图','Almaty',4,-15,'middle'],
 ['xian','西安','Xi’an',12,2,'start'],
 ['vientiane','万象','Vientiane',-11,-8,'end'],
];
function renderMarker([id,zh,en,dx,dy,anchor]){
 const [x,y]=at(id).map(Math.round);
 const label=(lang,name)=>'<text class="hub-map-'+lang+'" x="'+(x+dx)+'" y="'+(y+dy)+'" text-anchor="'+anchor+'">'+encode(name)+'</text>';
 return '<circle class="hub-map-station" cx="'+x+'" cy="'+y+'" r="5"/>'+label('zh',zh)+label('en',en);
}
let svg;
export function renderHomeMap(source){
 const marker='<!-- hub:overview-map -->';
 if(!source.includes(marker))return source;
 if(!svg){
  const networks=routes.map(route=>path([at(route.points[0]),...(route.via||[]).map(project),at(route.points.at(-1))])).join('');
  const lanesByStyle=new Map();
  for(const edge of corridorEdges()){
   const shared=edge.corridors.length>1;
   const color=shared?sharedRouteColor:edge.corridors[0].color;
   if(!/^#[a-f0-9]{6}$/i.test(color)||!['land','sea','planned'].includes(edge.kind))throw Error('Invalid overview route');
   const key=[edge.kind,color,shared?' hub-map-shared':''].join('|');
   lanesByStyle.set(key,(lanesByStyle.get(key)||'')+path(edge.nodes.map(at)));
  }
  const lanes=[...lanesByStyle].map(([key,data])=>{
   const [kind,color,shared]=key.split('|');
   return '<path class="hub-map-route hub-map-route-'+kind+shared+'" stroke="'+color+'" d="'+data+'"/>';
  }).join('');
  svg='<svg id="hub-overview-map" viewBox="'+bounds.join(' ')+'" role="img" aria-labelledby="hub-map-title hub-map-caption" data-no-translate xmlns="http://www.w3.org/2000/svg">'+
   '<path class="hub-map-land" d="'+basemap()+'"/><path class="hub-map-network" d="'+networks+'"/>'+lanes+markers.map(renderMarker).join('')+'</svg>';
  if(Buffer.byteLength(svg)>36*1024)throw Error('Homepage map exceeds its 36 KiB inline budget.');
 }
 return source.replace(marker,svg);
}
