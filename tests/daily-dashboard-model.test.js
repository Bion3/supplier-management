import test from 'node:test';
import assert from 'node:assert/strict';
import {chinaDay,rangeStart,normalizeRun,dailyStats,isStale,isOverdueMail,websiteQuoteWarnings} from '../src/daily-dashboard-model.js';
test('Beijing day and timezone boundaries use UTC+8 not browser local timezone',()=>{
 assert.equal(chinaDay('2026-10-29T16:00:00Z'),'2026-10-30');
 assert.equal(rangeStart('today',new Date('2026-10-30T08:00:00Z')).toISOString(),'2026-10-29T16:00:00.000Z');
 assert.equal(rangeStart('7d',new Date('2026-10-30T08:00:00Z')).toISOString(),'2026-10-23T16:00:00.000Z');
});
test('real task families normalize status and workload correctly',()=>{
 const map=normalizeRun('map',{id:'a',city:'Hamburg',keyword:'freight',radius_km:50,status:'completed',processed:500,inserted:120,created_at:'2026-10-30T00:00:00Z'});
 const expo=normalizeRun('exhibition',{id:'b',status:'partial',scanned:30,added:8,started_at:'2026-10-30T00:00:00Z'});
 const enrich=normalizeRun('enrich',{id:'c',status:'running',added_count:2,checked_pages:3,started_at:'2026-10-30T00:00:00Z'});
 assert.equal(map.phase,'completed');assert.equal(expo.phase,'attention');assert.equal(enrich.phase,'running');
 assert.deepEqual(dailyStats([map,expo,enrich]),{total:3,running:1,completed:1,attention:1,leads:120,contacts:2});
 assert.equal(isStale(enrich,new Date('2026-10-30T05:01:00Z')),true);
});

test('production mail tasks distinguish drafts, processing, overdue, unknown and bounces',()=>{
 const common={id:'m',created_at:'2026-10-30T00:00:00Z',scheduled_at:'2026-10-30T03:00:00Z'};
 const queue=normalizeRun('mail',{...common,status:'scheduled'});
 assert.equal(queue.phase,'queued');assert.equal(queue.date,common.created_at);
 assert.equal(isOverdueMail(queue,new Date('2026-10-30T05:01:00Z')),true);
 assert.equal(isOverdueMail(normalizeRun('mail',{...common,status:'draft'}),new Date('2026-10-30T05:01:00Z')),false);
 assert.equal(normalizeRun('mail',{...common,status:'sending'}).phase,'running');
 assert.equal(normalizeRun('mail',{...common,status:'unknown'}).phase,'attention');
 assert.equal(normalizeRun('mail',{...common,status:'sent',delivery_status:'bounce_invalid'}).phase,'attention');
 assert.equal(normalizeRun('mail',{...common,status:'sent'}).phase,'completed');
});


test('quote coverage issues are separate and direct users to the correct sale toolbar',()=>{
 const result=(...transport)=>({status:'fulfilled',value:transport.map(transport=>({transport}))});
 assert.deepEqual(websiteQuoteWarnings(result()).map(({mode,href})=>[mode,href]),[
  ['fcl','/fcl-rail.html#website-sale-adoption'],['lcl','/rail-rates.html#website-sale-adoption']
 ]);
 assert.deepEqual(websiteQuoteWarnings(result('fcl','fcl')).map(i=>i.mode),['lcl']);
 assert.deepEqual(websiteQuoteWarnings(result('lcl')).map(i=>i.mode),['fcl']);
 assert.deepEqual(websiteQuoteWarnings(result('fcl','lcl')),[]);
 for(const r of [{status:'rejected'},{status:'fulfilled',value:null},{status:'fulfilled',value:[null]}]){
  assert.deepEqual(websiteQuoteWarnings(r).map(i=>[i.type,i.href]),[['unavailable',undefined]]);
 }
});
