import {findCountry,normalizeCountry} from './country-catalog.js';
import {distance} from './lead-map-model.js';
export const mapPlacesVersion='20261219';
export const mapPlaceShards=['af','gl','mr','sz'];
export const mapLocationKey=value=>String(value||'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/ł/g,'l').replace(/[\s-]+/g,' ').trim();

export function standardMapPoint(lat,lng){
 if(!Number.isFinite(lat)||Math.abs(lat)>90||!Number.isFinite(lng))return null;
 return [lat,((lng+180)%360+360)%360-180];
}
function insideRing(ring,lng,lat){
 let inside=false;
 for(let i=0,j=ring.length-1;i<ring.length;j=i++){
  const [xi,yi]=ring[i],[xj,yj]=ring[j];
  if((yi>lat)!==(yj>lat)&&lng<(xj-xi)*(lat-yi)/(yj-yi)+xi)inside=!inside;
 }
 return inside;
}
export function mapCountryAt(geo,lat,lng){
 const p=standardMapPoint(lat,lng);
 if(!p)return null;
 const [y,x]=p,codes=new Map();
 for(const feature of geo?.features||[]){
  const {type,coordinates}=feature.geometry||{};
  const polys=type==='Polygon'?[coordinates]:type==='MultiPolygon'?coordinates:[];
  if(!polys.some(rings=>rings.length&&insideRing(rings[0],x,y)&&!rings.slice(1).some(ring=>insideRing(ring,x,y))))continue;
  const country=findCountry(feature.id)||findCountry(feature.properties?.name);
  if(country)codes.set(country.iso2,country);
 }
 return codes.size===1?[...codes.values()][0]:null;
}
export function nearestMapCities(cityIndex,code,lat,lng){
 // Choose only populated places in the country containing the point, not
 // across a border. Names describe the closest listed city, not boundaries.
 return (cityIndex?.[code]||[]).map(([city,y,x,population,region])=>({city,region,population,km:distance(lat,lng,y,x)}))
  .filter(row=>row.km<=45&&row.city)
  .sort((a,b)=>a.km-b.km||b.population-a.population||a.city.localeCompare(b.city))
  .slice(0,5);
}
function readMapJSON(url){
 return fetch(url,{signal:AbortSignal.timeout(8000)}).then(r=>{if(!r.ok)throw Error('地图地名资料暂不可用');return r.json();});
}
export function createMapPlaceLookup(read=readMapJSON){
 const files=new Map();
 const get=url=>{
  if(!files.has(url)){
   const promise=Promise.resolve().then(()=>read(url)).catch(error=>{files.delete(url);throw error;});
   files.set(url,promise);
  }
  return files.get(url);
 };
 return async (lat,lng)=>{
  const p=standardMapPoint(lat,lng);
  if(!p)return {country:null,nearby:[]};
  const country=mapCountryAt(await get('/src/logistics-world.geojson'),...p);
  if(!country)return {country:null,nearby:[]};
  const shard=mapPlaceShards.find(g=>g[0]<=country.iso2[0].toLowerCase()&&country.iso2[0].toLowerCase()<=g[1]);
  const cities=shard?await get('/src/immutable/lead-map-places-'+shard+'-'+mapPlacesVersion+'.json'):{};
  return {country,nearby:nearestMapCities(cities,country.iso2,...p)};
 };
}
export function mapTaskLocationMatches(task,place){
 return mapLocationKey(normalizeCountry(task?.country))===mapLocationKey(normalizeCountry(place?.country))
  &&taskCityKey(task?.city)===taskCityKey(place?.name);
}

function taskCityKey(value){const key=mapLocationKey(value);return ({warszawa:'warsaw',praha:'prague',wien:'vienna',koln:'cologne',munchen:'munich',milano:'milan'})[key]||key;}
