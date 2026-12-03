import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {renderHubCorridors} from '../scripts/render-hub-corridors.mjs';
import {renderHomeMap} from '../scripts/render-home-map.mjs';
import {corridors} from '../src/logistics-corridors.js';

test('homepage has a lightweight inline map and labels the descriptions as a subset',()=>{
 const source=readFileSync(new URL('../hub.html',import.meta.url),'utf8');
 const rendered=renderHomeMap(renderHubCorridors(source));
 assert.equal((rendered.match(/data-corridor-id=/g)||[]).length,corridors.filter(c=>c.overviewSummary!==false).length);
 assert.equal((rendered.match(/class="hub-corridor-zh"/g)||[]).length,corridors.filter(c=>c.overviewSummary!==false).length);
 assert.equal((rendered.match(/class="hub-corridor-en"/g)||[]).length,corridors.filter(c=>c.overviewSummary!==false).length);
 assert.match(rendered,/部分通道简介/);
 assert.match(rendered,/仅展示部分线路与主要站点/);
 assert.doesNotMatch(rendered,/九条通道简介|hub-map\.js|logistics-world\.geojson/);
 assert.match(rendered,/href="\/logistics-map\.html"/);
 const svg=rendered.match(/<svg id="hub-overview-map"[\s\S]+?<\/svg>/)?.[0];
 assert(svg);
 assert.match(svg,/class="hub-map-land" d="M/);
 for(const kind of ['land','sea','planned'])assert.match(svg,new RegExp('hub-map-route-'+kind));
 assert.doesNotMatch(svg,/undefined|NaN|\bhref=|<script/);
 assert(Buffer.byteLength(svg)<36*1024);
 assert.equal(renderHomeMap(rendered),rendered);
 assert.equal(renderHubCorridors(rendered),rendered);
});

test('new corridors are explicitly sourced, use valid nodes, and shared segments draw once per transport mode',async()=>{
 const {corridors,corridorEdges,sharedRouteColor,extraHubs}=await import('../src/logistics-corridors.js');
 const {hubs}=await import('../src/logistics-base-network.js');
 const {regions,regionalHubs,nodeInRegion}=await import('../src/logistics-regions.js');
 const {corridorEnglish}=await import('../src/logistics-map-locale.js');
 const known=new Map([...hubs,...extraHubs,...regionalHubs].map(node=>[node.id,node]));
 const edges=corridorEdges();
 const keys=edges.map(edge=>JSON.stringify([edge.kind,...edge.nodes]));assert.equal(keys.length,new Set(keys).size);
 const shared=edges.find(e=>e.kind==='land'&&e.nodes.includes('almaty')&&e.nodes.includes('shymkent'));
 assert.deepEqual(shared.corridors.map(c=>c.id),[3,11]);
 assert.match(sharedRouteColor,/^#[a-f0-9]{6}$/);
 for(const [id,waypoints,region,regional] of [
  [10,['mala','bialapodlaska','siedlce','warsaw'],'europe','siedlce'],
  [11,['almaty','shymkent','saryagash','tashkent'],'central','saryagash'],
  [12,['kunming','mohan','boten','luangprabang','vientiane'],'southeast','boten']
 ]){
  const c=corridors.find(item=>item.id===id);
  assert.deepEqual(c.segments[0].nodes,waypoints);assert.equal(c.segments[0].kind,'land');
  assert(corridorEnglish[id].name);assert(c.sources.every(x=>new URL(x.url).protocol==='https:'));
  assert(regions.some(r=>r.id===region));assert(nodeInRegion(known.get(regional),region));
 }
 assert(edges.every(e=>e.nodes.every(id=>known.has(id))));
});

test('the public-map network is accounted for in one catalog, not drawn as a parallel source layer',async()=>{
 const {routes}=await import('../src/logistics-base-network.js');
 const {corridors,corridorEdges,supersededNetworkLinks}=await import('../src/logistics-corridors.js');
 const included=new Set(corridors.flatMap(c=>c.segments.map(s=>s.networkId).filter(Boolean)));
 assert.equal(included.size,55);
 assert.equal(routes.length,61);
 assert(routes.every(route=>included.has(route.id)||Object.hasOwn(supersededNetworkLinks,route.id)));
 assert(!included.has('europe-mala'));assert(!included.has('turkiye-istanbul'));
 const shore=corridorEdges().filter(e=>e.nodes.includes('aktau')&&e.nodes.includes('baku'));
 assert.equal(shore.length,1);assert.equal(shore[0].kind,'sea');
 for(const [id,link] of [[13,'europe-hamburg'],[14,'border-manchuria'],[15,'central-almaty'],[16,'f-zhengzhou']]){
  assert(corridors.find(c=>c.id===id).segments.some(s=>s.networkId===link));
 }
 const shaped=corridorEdges().find(e=>e.nodes.includes('xian')&&e.nodes.includes('alashankou'));
 assert.equal(shaped.via.length,3);
 assert.doesNotMatch(readFileSync(new URL('../logistics-map.html',import.meta.url),'utf8'),/base-network|官网线路/);
 assert.doesNotMatch(renderHomeMap(renderHubCorridors(readFileSync(new URL('../hub.html',import.meta.url),'utf8'))),/hub-map-network/);
});
