import {hubs} from './logistics-base-network.js';
import {extraHubs,corridorEdges,corridors} from './logistics-corridors.js';
import {regionalHubs,regions,nodeInRegion} from './logistics-regions.js';
import {stationNamesEn,normalizeSearch} from './logistics-map-locale.js';

export const nodes=Object.fromEntries([...hubs,...extraHubs,...regionalHubs].map(node=>[node.id,node]));
const edges=corridorEdges();
const corridorIds=new Set(corridors.map(c=>String(c.id)));
const regionIds=new Set(regions.map(r=>r.id));
const normalize=value=>normalizeSearch(String(value??'').trim().slice(0,100));
const stationIndex=Object.values(nodes).map(node=>{
 const names=[node.label,node.id,node.en||stationNamesEn[node.id],...(node.aliases||[])].filter(Boolean).map(normalize);
 return {node,names};
});

export function readMapFilters(params){
 const route=params.get('route'),region=params.get('region');
 return {
  route:corridorIds.has(route)?route:'all',
  region:regionIds.has(region)?region:'all',
  query:(params.get('place')??'').trim().slice(0,100)
 };
}

export function mapScope(route='all',region='all',station=null){
 const inRegion=id=>nodeInRegion(nodes[id],region);
 const routeEdges=route==='all'?edges:edges.filter(edge=>edge.corridors.some(c=>String(c.id)===route));
 const stationIds=(route==='all'?Object.keys(nodes):[...new Set(routeEdges.flatMap(edge=>edge.nodes))]).filter(inRegion);
 const focus=stationIds.includes(station)?station:null;
 const visibleEdges=routeEdges.filter(edge=>edge.nodes.some(inRegion)&&(!focus||edge.nodes.includes(focus)));
 const visibleStations=focus?stationIds.filter(id=>id===focus||visibleEdges.some(edge=>edge.nodes.includes(id))):stationIds;
 return {edges:visibleEdges,stationIds,visibleStations,focus};
}

export function findMapStations(stationIds,query){
 const ids=new Set(stationIds),q=normalize(query);
 return stationIndex
  .filter(({node,names})=>ids.has(node.id)&&(!q||names.some(name=>name.includes(q))))
  .sort((a,b)=>Number(b.names.includes(q))-Number(a.names.includes(q)))
  .map(({node})=>node);
}
