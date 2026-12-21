import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {mailStateMatches} from '../src/mail-drafts.js';

const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');

test('CRM keeps the business region alongside location and other primary filters and one batch-stage editor',()=>{
 const html=read('crm.html'),ids=[...html.matchAll(/\sid="([^"]+)"/g)].map(m=>m[1]);
 assert.equal(new Set(ids).size,ids.length);
 const primary=html.slice(html.indexOf('<div class="toolbar">'),html.indexOf('<details class="crm-filters">'));
 assert.deepEqual([...primary.matchAll(/<(?:input|select) id="([^"]+)"/g)].map(m=>m[1]),['search','stage-filter','region-country-filter','region-filter','business-region-filter','due']);
 assert.match(primary,/id="clear-filters"/);
 for(const id of ['source-filter','directory-filter','contact-filter','mail-group-filter']) assert.match(html,new RegExp('id="'+id+'"'));
 assert.doesNotMatch(html,/id="(?:bulk-stage|apply-bulk-stage)"/);
 assert.match(read('src/crm-bulk.js'),/name="development_stage"/);
 const detail=html.slice(html.indexOf('<dialog id="detail"'),html.indexOf('<dialog id="mail-permission-editor"'));
 assert(detail.indexOf('followup-form')<detail.indexOf('portal-account-panel'));
 assert.match(detail,/<details id="portal-account-panel"/);
});

test('CRM offers unsent history in the existing send-record filter',async()=>{
 const select=read('crm.html').match(/<select id="mail-sent-filter">([\s\S]*?)<\/select>/)?.[1];
 assert.deepEqual([...select.matchAll(/<option value="([^"]*)">/g)].map(m=>m[1]),['','sent','unsent','1m','3m','6m','12m']);
 assert.match(select,/<option value="unsent">无成功发送记录<\/option>/);
 const {crmFilterFields,compactCrmFilters}=await import('../src/crm-page-model.js');
 assert.equal(crmFilterFields.mail_sent,'mail-sent-filter');
 assert.deepEqual(compactCrmFilters({mail_sent:'unsent',region:'波兰'}),{mail_sent:'unsent',region:'波兰'});
});

test('mail has one preview action, one state switch, and distinct inbox navigation',()=>{
 const html=read('mail.html'),inbox=read('inbox.html');
 assert.match(html,/id="compose-preview"/);
 assert.doesNotMatch(html,/id="(?:preview|quick-test)"|<select id="draft-status"/);
 assert.equal((html.match(/data-mail-state=/g)||[]).length,7);
 assert.match(html,/href="\/mail\.html" aria-current="page"/);
 assert.match(inbox,/href="\/inbox\.html" aria-current="page"/);
 assert(mailStateMatches('scheduled','queue'));
 assert(mailStateMatches('sending','queue'));
 assert(mailStateMatches('sent','issues','bounce_invalid'));
 assert(!mailStateMatches('draft','queue'));
});

test('CRM removes only empty filters before calling the paged query', async()=>{
 const {compactCrmFilters}=await import('../src/crm-page-model.js');
 assert.deepEqual(compactCrmFilters({query:'',region:'波兰',owner:null,excluded:false,n:0,role:'同行'}),{region:'波兰',excluded:false,n:0,role:'同行'});
});

test('date view does not hide search matches, established customer lists or older due work', async()=>{
 const {crmRecentScope}=await import('../src/crm-page-model.js');
 assert(crmRecentScope('all','recent',{region:'波兰'}));
 for(const filters of [{query:'old@example.test'},{due:'overdue'},{contact_added_from:'2026-12-08'}])assert(!crmRecentScope('all','recent',filters));
 assert(!crmRecentScope('key','recent'));assert(!crmRecentScope('peers','recent'));assert(!crmRecentScope('all','all'));
});

test('mail date range uses Beijing dawn, includes unresolved history, and honors all history',async()=>{
 const {mailHistoryPath}=await import('../src/mail-history-scope.js');
 const date=Date.parse('2026-12-07T16:02:00Z'),recent=decodeURIComponent(mailHistoryPath('30',date));
 assert.match(recent,/sent_at.gte.2026-11-08T16:00:00.000Z/);
 assert.match(recent,/and\(sent_at.is.null,created_at.gte/);
 assert.match(recent,/draft,scheduled,sending,failed,unknown/);
 assert.match(recent,/bounce_review/);
 assert.equal(mailHistoryPath('all',date),'freight_mail_messages');
});

test('monthly current view honors validity windows, not creation time or drafts',async()=>{
 const {currentMonthlyRates}=await import('../src/monthly-price-model.js');
 const r={id:'old',created_at:'2025-01-01',f:'2026-11-20',u:'2026-12-08'};
 const i={active:[r,{f:'2026-12-09',u:'2026-12-30'},{f:'2026-12-01',u:'2026-12-07'},{u:'2026-12-10'}],draft:[{...r,id:'draft'}]};
 assert.deepEqual(currentMonthlyRates(i,'2026-12-08'),[r]);
 assert.deepEqual(currentMonthlyRates({...i,task:{paused:true}},'2026-12-08'),[]);
});

test('bulk mail permission lists only scoped email addresses and deduplicates by normalized address',async()=>{
 const {permissionCandidates}=await import('../src/crm-mail-bulk-permission.js');
 assert.deepEqual(permissionCandidates([{id:'a',company_name:'Jumbo'},{id:'b',company_name:'Other'}],[
 {id:'a1',company_id:'a',channel:'邮箱',value:' OPS@example.test ',status:'待核实'},
 {id:'b1',company_id:'b',channel:'邮箱',value:'ops@example.test',status:'有效'},
 {id:'a2',company_id:'a',channel:'电话',value:'555',status:'有效'},
 {id:'x',company_id:'not-selected',channel:'邮箱',value:'offscope@example.test',status:'有效'}
 ]),[{id:'b1',email:'ops@example.test',status:'有效',allowed:false,company:'Other'}]);
});

test('CRM region suggestions and server aliases share the same bilingual entries',async()=>{
 const {CRM_REGIONS,crmRegionLabel,mountCrmRegionOptions}=await import('../src/crm-region-options.js');
 const sql=read('supabase/migrations/20261217072434_crm_bilingual_region_filter.sql');
 const list={ownerDocument:{createElement:()=>({})},replaceChildren(...options){this.options=options;}};
 mountCrmRegionOptions(list);
 assert.equal(list.options[0].value,'汉堡 / Hamburg');
 assert.equal(new Set(list.options.map(o=>o.value)).size,CRM_REGIONS.length);
 for(const region of CRM_REGIONS){
  const expected=[...region,crmRegionLabel(region)].map(s=>"'"+s.toLowerCase().replaceAll("'","''")+"'").join(',');
  assert.ok(sql.includes('array['+expected+']'),crmRegionLabel(region));
 }
 const html=read('crm.html');
 assert.match(html,/<input id="region-filter" list="crm-region-options"/);
 assert.match(html,/<datalist id="crm-region-options">/);
});

test('CRM builds a country-only or country-plus-city filter, never an unscoped city',async()=>{
 const {crmLocationFilters}=await import('../src/crm-location-filter.js');
 assert.deepEqual(crmLocationFilters('','汉堡'),{});
 assert.deepEqual(crmLocationFilters('DE',' '),{region_country:'DE'});
 assert.deepEqual(crmLocationFilters('DE',' 汉堡 / Hamburg '),{region_country:'DE',region_city:'汉堡 / Hamburg'});
 assert.match(read('crm.html'),/<select id="region-country-filter">/);
 assert.match(read('crm.html'),/<input id="region-filter"[^>]+disabled>/);
});


test('business region can be combined with company location across all dates',async()=>{
 const {crmFilterFields,crmViewFilters,crmRecentScope,compactCrmFilters}=await import('../src/crm-page-model.js');
 assert.equal(crmFilterFields.business_region,'business-region-filter');
 const scoped=crmViewFilters('all',{business_region:'IR',region_country:'CN',region_city:'Shanghai'});
 assert.equal(crmRecentScope('all','recent',scoped),false);
 assert.deepEqual(compactCrmFilters(scoped),{business_region:'IR',region_country:'CN',region_city:'Shanghai'});
 assert.equal(crmRecentScope('all','recent',{business_region:''}),true);
 assert.match(read('src/crm.js'),/actual\.business_region\?'freight_crm_business_page'/);
});
