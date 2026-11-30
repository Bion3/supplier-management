import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {hubs} from '../src/logistics-base-network.js';
import {extraHubs,corridors,corridorNodeIds} from '../src/logistics-corridors.js';
import {taskPages} from '../src/workspace-model.js';
test('nine corridors have valid geographic nodes and segment modes',()=>{const nodes=new Map([...hubs,...extraHubs].map(n=>[n.id,n]));assert.equal(new Set(corridors.map(c=>c.id)).size,9);for(const c of corridors)for(const s of c.segments){assert.ok(['land','road','sea','planned'].includes(s.kind));assert.ok(s.nodes.length>=2);for(const id of s.nodes){const n=nodes.get(id);assert.ok(n,id);assert.ok(n.lon>=-180&&n.lon<=180&&n.lat>=-90&&n.lat<=90);}}});
test('uncompleted railway segments and road-based CPEC are explicit',()=>{const get=id=>corridors.find(c=>c.id===id);assert.ok(get(2).segments.some(s=>s.nodes.join(' ')==='astara rasht'&&s.kind==='planned'));for(const id of [5,7,8,9])assert.ok(get(id).segments.some(s=>s.kind==='planned'));assert.ok(get(6).segments.every(s=>s.kind==='road'));assert.ok(get(1).segments.some(s=>s.nodes.join(' ')==='aktau baku'&&s.kind==='sea'));});
test('map is in task shell and built with authentication',()=>{assert.ok(taskPages.has('/logistics-map.html'));const html=readFileSync('dist/logistics-map.html','utf8');assert.ok(html.includes('data-auth-boot'));assert.ok(readFileSync('src/nav.js','utf8').includes('/logistics-map.html'));assert.ok(JSON.parse(readFileSync('src/logistics-world.geojson')).features.length>0);});

test('overview retains all 50 corridor points including reference-map secondary hubs',()=>{
 const ids=corridorNodeIds();assert.equal(ids.length,50);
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
