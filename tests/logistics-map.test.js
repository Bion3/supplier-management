import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {hubs} from '../src/logistics-base-network.js';
import {extraHubs,corridors,corridorNodeIds} from '../src/logistics-corridors.js';
import {taskPages,taskURL} from '../src/workspace-model.js';
import {nodes as mapNodes,mapScope,findMapStations,readMapFilters} from '../src/logistics-map-filters.js';
import {readdirSync} from 'node:fs';
test('all corridors have valid geographic nodes and segment modes',()=>{const nodes=new Map(Object.entries(mapNodes));assert.equal(new Set(corridors.map(c=>c.id)).size,corridors.length);assert.ok(corridors.length>=9);for(const c of corridors)for(const s of c.segments){assert.ok(['land','road','sea','planned'].includes(s.kind));assert.ok(s.nodes.length>=2);for(const id of s.nodes){const n=nodes.get(id);assert.ok(n,id);assert.ok(n.lon>=-180&&n.lon<=180&&n.lat>=-90&&n.lat<=90);}}});
test('uncompleted railway segments and road-based CPEC are explicit',()=>{const get=id=>corridors.find(c=>c.id===id);assert.ok(get(2).segments.some(s=>s.nodes.join(' ')==='astara rasht'&&s.kind==='planned'));for(const id of [5,7,8,9])assert.ok(get(id).segments.some(s=>s.kind==='planned'));assert.ok(get(6).segments.every(s=>s.kind==='road'));assert.ok(get(1).segments.some(s=>s.nodes.join(' ')==='aktau baku'&&s.kind==='sea'));});
test('map is in task shell and built with authentication',()=>{assert.ok(taskPages.has('/logistics-map.html'));const build=readFileSync('scripts/build.mjs','utf8');assert.match(build,/'logistics-map.html'/);assert.match(build,/data-auth-boot/);assert.ok(readFileSync('src/nav.js','utf8').includes('/logistics-map.html'));assert.ok(JSON.parse(readFileSync('src/logistics-world.geojson')).features.length>0);});

test('overview retains the core corridor points including reference-map secondary hubs',()=>{
 const ids=corridorNodeIds();assert.equal(ids.length,new Set(ids).size);assert.ok(ids.length>=50);
 for(const id of ['stpetersburg','astrakhan','atyrau','makhachkala','beineu','bereket','incheh','kuryk','alat','alashankou','poti','kars','astara','anzali','rasht','bukhara','ashgabat','sarakhs','torghundi','herat','termez','mazar','kharlachi','islamabad','karachi','jebel','riyadh','jordan','haifa','mosul','baghdad','faw','andijan'])assert.ok(ids.includes(id),id);
 assert.ok(corridorNodeIds(1).includes('kuryk'));assert.ok(!corridorNodeIds(1).includes('mumbai'));
});

test('every station and corridor has English content and search supports accents',async()=>{
 const {stationNamesEn,corridorEnglish,normalizeSearch}=await import('../src/logistics-map-locale.js');
 const {regionalHubs,regions}=await import('../src/logistics-regions.js');
 for(const h of [...hubs,...extraHubs,...regionalHubs])assert.ok(h.en||stationNamesEn[h.id],h.id);
 for(const c of corridors)for(const field of ['name','status','note'])assert.ok(corridorEnglish[c.id][field]);
 assert.equal(normalizeSearch('Małaszewicze'),'malaszewicze');assert.equal(normalizeSearch('Liège'),'liege');
 for(const id of ['europe','central','russia','china','southeast'])assert.ok(regions.some(r=>r.id===id));
 const bounds=regions.find(r=>r.id==='southeast').bounds;
 for(const id of ['singapore','jakarta','hanoi','bangkok']){const n=regionalHubs.find(n=>n.id===id);assert.ok(n.lon>=bounds[0]&&n.lon<=bounds[1]&&n.lat<=bounds[2]&&n.lat>=bounds[3]);}
});

test('all map stations have a supplier lookup scope and cross-border pairs stay separate',()=>{
 const file=readdirSync('supabase/migrations').find(f=>f.endsWith('_crm_map_station_suppliers.sql'));
 const sql=readFileSync('supabase/migrations/'+file,'utf8');
 const latest=readFileSync('supabase/migrations/20261217092000_crm_map_tehran_station_places.sql','utf8');
 const scopes=Object.fromEntries([...latest.matchAll(/^ \('([a-z0-9]+)', '([A-Z]{2})', array/gm)].map(m=>[m[1],m[2]]));
 assert.deepEqual(Object.keys(scopes).sort(),Object.keys(mapNodes).sort());
 for(const [,id,country] of sql.matchAll(/^ \('([a-z0-9]+)', '([A-Z]{2})', array/gm))assert.equal(scopes[id],country,id);
 assert.deepEqual(Object.keys(scopes).sort(),mapScope().stationIds.sort());
 for(const [a,b] of [['alashankou','dostyk'],['khorgos','altynkol'],['mala','brest'],['manzhouli','zabaikalsk']])assert.notEqual(scopes[a],scopes[b]);
 assert.equal(taskURL('/index.html?supplier=abc','https://crm.example'), '/?supplier=abc');
 assert.match(sql,/security invoker/);assert.match(sql,/from public,anon;/);assert.match(sql,/enable row level security/);
});

test('Tehran route filters preserve the ordered stations and mode of each new corridor',()=>{
 const [astara,turkiye]=[17,18].map(id=>corridors.find(c=>c.id===id));
 const chain=c=>c.segments.flatMap((s,i)=>i?s.nodes.slice(1):s.nodes);
 assert.deepEqual(chain(astara),['absheronport','baku','alyatstation','astara','rasht','tehran']);
 assert.deepEqual(chain(turkiye),['baku','tbilisi','akhalkalaki','kars','tatvan','van','kapikoy','tehran']);
 assert.notEqual(astara.color,turkiye.color);
 const checkEdge=(scope,a,b,kind)=>assert.ok(scope.edges.some(e=>e.kind===kind&&e.nodes.includes(a)&&e.nodes.includes(b)),a+'–'+b);
 const a=mapScope('17','westasia'), t=mapScope('18','westasia');
 assert.equal(a.stationIds.length,6);assert.equal(t.stationIds.length,8);
 checkEdge(a,'astara','rasht','road');checkEdge(mapScope('2'),'astara','rasht','planned');
 assert.ok(!a.edges.some(e=>e.kind==='planned'));
 checkEdge(t,'kars','tatvan','road');checkEdge(t,'tatvan','van','sea');
 assert.equal(mapScope('18','westasia','kapikoy').focus,'kapikoy');
 assert.equal(readMapFilters(new URLSearchParams('route=18&region=westasia')).route,'18');
 for(const keyword of ['Kapikoy','Kapıköy','卡珀柯伊'])assert.deepEqual(findMapStations(t.stationIds,keyword).map(n=>n.id),['kapikoy']);
 assert.deepEqual(findMapStations(a.stationIds,'Alat Station').map(n=>n.id),['alyatstation']);
});
