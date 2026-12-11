import test from 'node:test';
import assert from 'node:assert/strict';
import {distance,normalize,parseGeoText,classify,contactChannels,contactFilterMatches,contactPriority,matchesIndustryKeyword} from '../src/lead-map-model.js';
const id='11111111-2222-4333-8444-555555555555';
test('Haversine returns zero at center and realistic 50 km distances',()=>{
 assert.equal(distance(53.5511,9.9937,53.5511,9.9937),0);
 const km=distance(53.5511,9.9937,53.99,9.9937);
 assert.ok(km>48&&km<50);
});
test('GeoJSON geometry Point yields trusted coordinates',()=>{
 const row=normalize({type:'Feature',geometry:{type:'Point',coordinates:[10.002,53.56]},properties:{id,names:{primary:'Hamburg Freight GmbH'},taxonomy:{primary:'freight_forwarding_agency'}}},'file');
 assert.equal(row.lng,10.002);assert.equal(row.lat,53.56);assert.equal(row.type,'freight');
});
test('missing geometry never makes false zero-zero points',()=>{
 assert.equal(normalize({id,name:'No Coordinates'},'file'),null);
 assert.equal(normalize({id,name:'Broken',lat:111,lng:10},'file'),null);
});
test('import parser deduplicates coordinates and rejects invalid rows',()=>{
 const lines=[
 {id,name:'Hamburg Cargo',lat:53.6,lng:10,category:'freight_and_cargo_service'},
 {id,name:'Hamburg Cargo',lat:53.6,lng:10,category:'freight_and_cargo_service'},
 {id:'22222222-2222-4222-8222-222222222222',name:'Lost Coordinates'}
 ];
 const result=parseGeoText(lines.map(x=>JSON.stringify(x)).join('\n'),'x.ndjson');
 assert.equal(result.original,3);assert.equal(result.rows.length,1);assert.equal(result.missing,1);
});
test('industry search categories are distinct',()=>{
 assert.equal(classify({name:'Example Import Export',category:'import_export_service'}),'trade');
 assert.equal(classify({name:'Wholesale Supplies',category:'wholesaler'}),'wholesale');
 assert.equal(classify({name:'Baltic Spedition',category:''}),'freight');
});

test('map page ships complete Leaflet CSS locally and build has matching stylesheet asset',async()=>{
 const {readFile}=await import('node:fs/promises');
 const html=await readFile(new URL('../lead-map.html',import.meta.url),'utf8');
 const stylesheet=await readFile(new URL('../src/vendor/leaflet.css',import.meta.url),'utf8');
 assert.match(html,/href="\/src\/vendor\/leaflet\.css"/);
 assert.doesNotMatch(html,/href="https:\/\/unpkg\.com\/leaflet/);
 assert.match(stylesheet,/\.leaflet-tile\s*,/);
 assert.match(stylesheet,/\.leaflet-map-pane/);
 assert.ok(stylesheet.length>10000,'full vendor CSS not fallback-only');
});

test('map normalization retains stored contacts and database row identity',()=>{
 const row=normalize({id,dbId:'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
  name:'Hamburg Forwarding GmbH',lat:53.55,lng:9.99,
  contacts:[{type:'email',value:'office@example.org',source_url:'https://example.org/contact'}],
  verification_status:'pending'},'database');
 assert.equal(row.dbId,'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee');
 assert.equal(row.contacts[0].value,'office@example.org');
 assert.equal(row.verificationStatus,'pending');
});
test('map HTML includes contact channels and explicit website verification',async()=>{
 const {readFile}=await import('node:fs/promises');
 const html=await readFile(new URL('../lead-map.html',import.meta.url),'utf8');
 const js=await readFile(new URL('../src/lead-map.js',import.meta.url),'utf8');
 assert.match(html,/<th>邮箱<\/th><th>电话<\/th><th>核实状态<\/th>/);
 assert.match(html,/id="map-verify"/);
 assert.match(js,/\/api\/lead-batch/);
 assert.match((await import('../src/lead-map-collection.js')).MAP_LEAD_FIELDS,/contacts,verification_status/);
});

test('contact-first sorting and absence filter reflect actual stored channels',()=>{
 const empty={contacts:[]};
 const email={contacts:[{type:'email',value:'sales@example.com'}]};
 const phone={contacts:[{type:'phone',value:'+49 40 1234567'}]};
 const both={contacts:[...email.contacts,...phone.contacts]};
 assert.deepEqual([empty,phone,email,both].map(contactPriority),[0,1,2,3]);
 assert.equal(contactFilterMatches(empty,'none'),true);
 assert.equal(contactFilterMatches(empty,'has_contact'),false);
 assert.equal(contactFilterMatches(email,'email'),true);
 assert.equal(contactFilterMatches(phone,'phone'),true);
 assert.equal(contactFilterMatches(both,'both'),true);
 assert.equal(contactFilterMatches(phone,'both'),false);
 assert.equal(contactChannels({contacts:[{type:'email',value:'nonsense'}]}).email,false);
});
test('map contact filter controls are present and default preserves all leads',async()=>{
 const {readFile}=await import('node:fs/promises');
 const html=await readFile(new URL('../lead-map.html',import.meta.url),'utf8');
 assert.match(html,/id="map-contact-filter"/);
 assert.match(html,/value="any" selected/);
 assert.match(html,/id="map-hide-no-contact"/);
 assert.match(html,/id="map-sort"/);
});

test('map can dispatch previously queued website research tasks',async()=>{
 const {readFile}=await import('node:fs/promises');
 const html=await readFile(new URL('../lead-map.html',import.meta.url),'utf8');
 const js=await readFile(new URL('../src/lead-map.js',import.meta.url),'utf8');
 assert.match(html,/id="map-dispatch-queued"/);
 assert.match(js,/lead_enrich_jobs\?select=id,lead_id&status=eq\.queued/);
 assert.match(js,/map-dispatch-queued/);
});

test('simplified map keeps one-click contact enrichment and advanced settings collapsed',async()=>{
 const {readFile}=await import('node:fs/promises');
 const html=await readFile(new URL('../lead-map.html',import.meta.url),'utf8');
 const js=await readFile(new URL('../src/lead-map.js',import.meta.url),'utf8');
 assert.match(html,/id="map-auto-contact"/);
 assert.match(html,/<details class="map-advanced">/);
 assert.match(html,/id="map-hide-no-contact"/);
 assert.match(js,/map-auto-contact/);
 assert.match(js,/action:'drain'/);
});

test('Duisburg logistics query matches German Spedition and Logistik names',()=>{
 assert.equal(matchesIndustryKeyword({name:'Rhein Spedition GmbH',category:'freight_forwarding_agency'},'logistics'),true);
 assert.equal(matchesIndustryKeyword({name:'Rhein Logistik',category:''},'logistics'),true);
 assert.equal(matchesIndustryKeyword({name:'Restaurant Berlin',category:'restaurant'},'logistics'),false);
});
test('mapped acquisition can create regional tasks outside Hamburg',async()=>{
 const {readFile}=await import('node:fs/promises');
 const js=await readFile(new URL('../src/lead-map.js',import.meta.url),'utf8');
 assert.match(js,/city:city.name,source:'overture'/);
 assert.match(js,/task_id:task.id,city:city.name/);
 assert.doesNotMatch(js,/自动采集试点仅支持 Hamburg/);
});

test('keyword search loads the current region without enqueueing collection',async()=>{
 const {readFile}=await import('node:fs/promises');
 const js=await readFile(new URL('../src/lead-map.js',import.meta.url),'utf8');
 const search=js.slice(js.indexOf('async function searchCompanies'),js.indexOf("$('map-search-button').onclick"));
 assert.match(search,/await loadRegion/);
 assert.doesNotMatch(search,/submitRegionCollection/);
 assert.match(js,/query\+'&offset='\+offset/);
});

test('map collection reads only the selected task and exact job evidence',async()=>{
 const {mapJobLeadQuery,mapJobMatches,jobProgressText,jobResultSnapshot}=await import('../src/lead-map-collection.js');
 const job={id:'10000000-0000-0000-0000-000000000001',task_id:'10000000-0000-0000-0000-000000000002',city:'gdansk',center_lat:54.1080805623092,center_lng:18.6358846946773,radius_km:50,keyword:'freight',customer_type:'all',status:'queued',processed:0,inserted:0,skipped:0,created_at:'2026-12-11T02:46:00Z'};
 const q=decodeURIComponent(mapJobLeadQuery(job));
 assert(q.includes('task_id=eq.'+job.task_id));
 assert(q.includes('source_evidence=cs.[{"job_id":"'+job.id+'"}]'));
 assert(q.includes('limit=500'));
 assert.equal(mapJobMatches(job,{...job,center_lat:54.1080805623,keyword:'FREIGHT'}),true);
 assert.equal(mapJobMatches(job,{...job,keyword:'import'}),false);
 assert.match(jobProgressText(job,Date.parse('2026-12-11T03:05:00Z')),/19 分钟.*尚未领取/);
 assert.match(jobProgressText({...job,status:'running'}),/尚未入库/);
 assert.notEqual(jobResultSnapshot(job),jobResultSnapshot({...job,inserted:1}));
 assert.throws(()=>mapJobLeadQuery({...job,id:'x&select=*'}),/无效/);
});
