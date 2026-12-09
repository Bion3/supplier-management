import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {embedLogisticsMap} from '../scripts/embed-logistics-map.mjs';
import {corridors} from '../src/logistics-corridors.js';

test('homepage mounts the exact logistics map with its normal filters and controls',()=>{
 const page=readFileSync(new URL('../logistics-map.html',import.meta.url),'utf8');
 const home=readFileSync(new URL('../hub.html',import.meta.url),'utf8');
 const rendered=embedLogisticsMap(home,page);
 const mapBody=page.split('<main class="corridor-page" data-no-translate>')[1].split('</main>')[0];
 assert(rendered.includes(mapBody));
 assert.equal((rendered.match(/id="corridor-map"/g)||[]).length,1);
 assert.match(rendered,/src="\/src\/logistics-map\.js"/);
 assert.match(rendered,/href="\/src\/logistics-map\.css"/);
 assert.doesNotMatch(rendered,/hub-overview-map|hub-map-open|hub-map-filters/);
 assert.equal(embedLogisticsMap(rendered,page),rendered);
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
});

test('route, region and place scopes exclude unrelated SVG elements and match bilingual station names',async()=>{
 const {mapScope,findMapStations,readMapFilters}=await import('../src/logistics-map-filters.js');
 const all=mapScope(),poland=mapScope('10','europe');
 assert(poland.edges.length<all.edges.length);
 assert(poland.stationIds.length<all.stationIds.length);
 assert(poland.edges.every(e=>e.corridors.some(c=>c.id===10)));
 assert.deepEqual(findMapStations(poland.stationIds,'华沙').map(h=>h.id),['warsaw']);
 assert.deepEqual(findMapStations(poland.stationIds,'biala podlaska').map(h=>h.id),['bialapodlaska']);
 assert.deepEqual(findMapStations(poland.stationIds,'万象'),[]);
 const warsaw=mapScope('10','europe','warsaw');
 assert.equal(warsaw.focus,'warsaw');
 assert.equal(warsaw.edges.length,1);
 assert(warsaw.visibleStations.includes('warsaw'));
 assert(!warsaw.visibleStations.includes('mala'));
 const asia=mapScope('all','southeast');
 assert(asia.stationIds.includes('vientiane'));
 assert(!asia.stationIds.includes('warsaw'));
 const standalone=mapScope('all','southeast','manila');
 assert.deepEqual(standalone.visibleStations,['manila']);
 assert.equal(standalone.edges.length,0);
 assert.equal(mapScope('10','china').edges.length,0);
 assert.deepEqual(readMapFilters(new URLSearchParams('route=10&region=europe&place=Warsaw')),{route:'10',region:'europe',query:'Warsaw'});
 assert.deepEqual(readMapFilters(new URLSearchParams('route=xxx&region=bad')),{route:'all',region:'all',query:''});
});

test('Kunming domestic feeder reaches Wuhan via named railway junctions in the shared catalog',async()=>{
 const {mapScope,nodes,findMapStations}=await import('../src/logistics-map-filters.js');
 const feeder=corridors.find(c=>c.id===16),ids=['kunming','guiyang','huaihua','zhuzhou','wuhan'];
 assert(feeder.segments.some(s=>s.kind==='land'&&JSON.stringify(s.nodes)===JSON.stringify(ids)));
 const scope=mapScope('16','china');
 assert(ids.every(id=>scope.stationIds.includes(id)));
 for(let i=1;i<ids.length;i++)assert(scope.edges.some(e=>e.nodes.includes(ids[i-1])&&e.nodes.includes(ids[i])));
 assert(nodes.guiyang.en);
 assert.equal(findMapStations(scope.stationIds,'Zhuzhou')[0].id,'zhuzhou');
 assert(mapScope('12','all','kunming').edges.some(e=>e.nodes.includes('mohan')));
});
