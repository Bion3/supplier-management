import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {mailStateMatches} from '../src/mail-drafts.js';

const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');

test('CRM keeps the business region alongside location and other primary filters and one batch-stage editor',()=>{
 const html=read('crm.html'),ids=[...html.matchAll(/\sid="([^"]+)"/g)].map(m=>m[1]);
 assert.equal(new Set(ids).size,ids.length);
 const primary=html.slice(html.indexOf('<div class="toolbar">'),html.indexOf('<details class="crm-filters">'));
 assert.deepEqual([...primary.matchAll(/<(?:input|select) id="([^"]+)"/g)].map(m=>m[1]),['search','stage-filter','region-country-filter','region-filter','business-region-filter','mail-permission-filter','mail-sent-filter','due']);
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
 assert.deepEqual([...select.matchAll(/<option value="([^"]*)">/g)].map(m=>m[1]),['','sent','unsent','7d','14d','1m','3m','6m','12m']);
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


test('single CRM mail-state filter matches the six computed company states across all dates',async()=>{
 const html=read('crm.html'),sql=read('supabase/migrations/20261223062200_crm_unified_mail_states.sql');
 const {crmFilterFields,crmRecentScope,compactCrmFilters}=await import('../src/crm-page-model.js');
 const select=html.match(/<select id="mail-permission-filter">([\s\S]*?)<\/select>/)[1];
 const names=['可联系','待确认','邮箱异常','停止联系','暂不开发','无邮箱'];
 assert.deepEqual([...select.matchAll(/<option>([^<]+)<\/option>/g)].map(x=>x[1]),names);
 assert.equal(crmFilterFields.mail_state,'mail-permission-filter');
 assert(!crmRecentScope('all','recent',{mail_state:'待确认'}));
 assert(!crmRecentScope('all','recent',{mail_sent:'7d'}));
 assert.match(sql,/when ''7d'' then now\(\)-interval ''7 days''/);
 assert.match(sql,/when ''14d'' then now\(\)-interval ''14 days''/);
 assert.deepEqual(compactCrmFilters({mail_state:'邮箱异常',business_region:'EU',mail_sent:'unsent'}),{mail_state:'邮箱异常',business_region:'EU',mail_sent:'unsent'});
 assert.match(sql,/public\.freight_crm_mail_company_states\(p_ids\)/);
 assert.match(sql,/p_mode in \('page','ids'\)/);
 assert.match(sql,/'_mail_contact_reason',coalesce\(m\.mail_state,'无邮箱'\)/);
 assert.match(sql,/when a\.explicit_stop then '停止联系'/);
 assert.match(sql,/when a\.blocked and a\.allowed then '停止联系'/);
 assert.match(sql,/freight_mail_contact_ready/);
 assert.match(sql,/mail_dns_result is distinct from 'invalid'/);
 assert.match(sql,/有退信，保留原状态/);
 assert.match(sql,/security invoker/);
});

test('bulk status dialog uses backend per-address state, supports pending and requires preview',async()=>{
 const {permissionCandidates}=await import('../src/crm-mail-bulk-permission.js');
 const rows=permissionCandidates([{id:'a',company_name:'A'}],[
 {id:'1',company_id:'a',channel:'邮箱',value:'valid@example.test',status:'有效',email_allowed:true,_mail_state:'可联系'},
 {id:'2',company_id:'a',channel:'邮箱',value:'blocked@example.test',status:'待核实',email_allowed:false,_mail_state:'停止联系'},
 {id:'3',company_id:'a',channel:'邮箱',value:'pending@example.test',status:'有效',email_allowed:false,_mail_state:'待确认'},
 {id:'4',company_id:'a',channel:'邮箱',value:'invalid@example.test',status:'失效',email_allowed:false,_mail_state:'邮箱异常'}
 ]);
 assert.deepEqual(rows.map(x=>x.mailState),['停止联系','邮箱异常','待确认','可联系']);
 const js=read('src/crm-mail-bulk-permission.js'),html=read('crm.html');
 assert.match(html,/id="crm-mail-bulk-scope"/);
 assert.match(html,/<option value="pending">待确认<\/option>/);
 assert.match(js,/p_preview:previewOnly/);
 assert.match(js,/new Set\(plan\.ready\)/);
 assert.match(js,/mode==='pending'\?'rpc\/freight_crm_bulk_mail_pending'/);
 assert.match(js,/stateFilter\.onchange=\(\)=>\{checked\.clear\(\)/);
});

test('bulk mail-state editor filters one state, previews scoped updates, and commits only reviewed addresses',async()=>{
 const {installCrmMailBulkPermission}=await import('../src/crm-mail-bulk-permission.js');
 class Node{
  constructor(){this.value='';this.children=[];this.events={};this.hidden=false;this.disabled=false;this.checked=false;this.textContent='';this.open=false;}
  append(...nodes){this.children.push(...nodes);} replaceChildren(...nodes){this.children=nodes;}
  querySelectorAll(tag){return this.children.flatMap(n=>n.children).filter(n=>n.type===tag);}
  addEventListener(name,fn){this.events[name]=fn;}
  showModal(){this.open=true;}
  close(){this.open=false;this.events.close?.();}
 }
 const nodes=new Map(),get=id=>{if(!nodes.has(id))nodes.set(id,new Node());return nodes.get(id)};
 const previous=globalThis.document;globalThis.document={getElementById:get,createElement:()=>new Node()};
 try{
  const requests=[];let refreshed=0,finishRefresh;
  const refreshGate=new Promise(resolve=>{finishRefresh=resolve;});
  const company={id:'co1',company_name:'Fixture'};
  const contacts=[
    {id:'p1',company_id:'co1',channel:'邮箱',value:'pending@example.test',status:'待核实',email_allowed:false,_mail_state:'待确认'},
    {id:'s1',company_id:'co1',channel:'邮箱',value:'stop@example.test',status:'有效',email_allowed:false,_mail_state:'停止联系'}
  ];
  installCrmMailBulkPermission({userId:()=> 'test-user',selected:()=>new Set(['co1']),currentState:()=> '待确认',onSaved:async()=>{refreshed++;return await refreshGate;},
   request:async(path,opts)=>{const body=JSON.parse(opts.body);requests.push({path,body});
     if(path.endsWith('freight_crm_selected_mail'))return {companies:[company],contacts,blocked:['stop@example.test'],states:[]};
     return {ready:['pending@example.test'],skipped:{},changed_addresses:1,changed_records:1};
   }});
  await get('bulk-mail-permission').onclick();
  assert.equal(get('crm-mail-bulk-scope').value,'待确认');
  assert.equal(get('crm-mail-bulk-rows').children.length,1);
  get('crm-mail-bulk-all').checked=true;get('crm-mail-bulk-all').onchange();
  get('crm-mail-bulk-action').value='pending';get('crm-mail-bulk-action').onchange();
  get('crm-mail-bulk-preview').onclick();
  await new Promise(r=>setImmediate(r));
  assert.equal(requests[1].path,'rpc/freight_crm_bulk_mail_pending');
  assert.deepEqual(requests[1].body,{p_contacts:[{id:'p1',email:'pending@example.test'}],p_preview:true});
  assert.equal(get('crm-mail-bulk-confirm').disabled,false);
  assert(!requests.some(x=>x.body.p_preview===false));
  get('crm-mail-bulk-confirm').onclick();await new Promise(r=>setImmediate(r));
  assert.deepEqual(requests[2].body,{p_contacts:[{id:'p1',email:'pending@example.test'}],p_preview:false});
  assert.equal(refreshed,1);
  assert.equal(get('crm-mail-bulk-permission').open,true,'dialog stays busy until the authoritative refresh completes');
  assert.match(get('crm-mail-bulk-status').textContent,/正在刷新筛选列表/);
  finishRefresh(true);await new Promise(r=>setImmediate(r));
  assert.equal(get('crm-mail-bulk-permission').open,false);
  assert.match(get('notice').textContent,/筛选结果及数量已刷新/);
 }finally{globalThis.document=previous}
});

test('mail status filter batches all normalized email flags without a per-address contact-table join',()=>{
 const sql=read('supabase/migrations/20261223065500_crm_mail_status_filter_performance.sql');
 const company=read('supabase/migrations/20261223065600_crm_mail_company_state_hash_join.sql');
 assert.match(sql,/from scoped where p_ids is null/);
 assert.match(sql,/p_ids is not null and c.channel='邮箱'/);
 assert.match(sql,/lower\(btrim\(c.value\)\)=any\(array\(select distinct addr from scoped\)\)/);
 assert.match(sql,/from address_inputs group by addr/);
 assert.match(sql,/security invoker/);
 assert.match(company,/freight_crm_mail_company_states\(text\[\]\) set enable_nestloop to off/);
 assert.doesNotMatch(sql+company,/update public\.freight_contacts|alter role|statement_timeout/i);
});

test('CRM result selection actions sit directly next to the result count and wrap together on small screens',()=>{
 const html=read('crm.html'),css=read('src/crm.css');
 assert.match(html,/<div class="crm-selection-top" role="group" aria-label="筛选结果选择"><span id="company-selection"><\/span><div class="crm-selection-actions"><button id="select-filtered"[^>]*aria-describedby="company-selection">全选筛选结果<\/button><button id="clear-selection"[^>]*aria-describedby="company-selection">取消选择<\/button><\/div><\/div>/);
 assert.match(css,/\.crm-selection-top\{display:flex;align-items:center;justify-content:flex-start;flex-wrap:wrap/);
 assert.match(css,/\.crm-selection-actions\{display:inline-flex;align-items:center;flex-wrap:wrap/);
 assert.doesNotMatch(css,/\.crm-selection-top #company-selection\{[^}]*margin-right:auto/);
 assert.match(css,/\.crm-selection\[data-selected=false\] #clear-selection\{display:none\}/);
});

test('CRM displays a compact email state and last successful send column without another full-database request',async()=>{
 const {crmLastSentLabel}=await import('../src/crm-page-model.js');
 assert.equal(crmLastSentLabel({_mail_history_visible:true,_mail_has_sent:true,_mail_last_sent_at:'2026-12-23T01:25:00Z'}).text,'2026-12-23 09:25');
 assert.equal(crmLastSentLabel({_mail_history_visible:true,_mail_has_sent:false}).text,'未发送');
 assert.equal(crmLastSentLabel({_mail_history_visible:true,_mail_has_sent:true}).text,'已发送 · 时间待核实');
 assert.equal(crmLastSentLabel({_mail_history_visible:false,_mail_has_sent:true,_mail_last_sent_at:'2026-12-23T01:25:00Z'}).text,'无权限查看');
 assert.equal(crmLastSentLabel({}).text,'—');
 const html=read('crm.html'),js=read('src/crm.js'),sql=read('supabase/migrations/20261223071500_crm_list_last_sent.sql');
 assert.match(html,/<th class="crm-mail-summary">邮件状态 \/ 最近发送<\/th>/);
 assert.match(js,/mailSummary\.append\(mark\)/);
 assert.match(js,/mailSummary\.append\(sentLabel\)/);
 assert.match(sql,/page_ids p join public\.freight_mail_messages m on m\.company_id=p\.id/);
 assert.match(sql,/m\.company_id is null and m\.status='sent' and m\.purpose<>'测试'/);
 assert.match(sql,/max\(sent_at\) last_sent_at/);
 assert.match(sql,/_mail_history_visible',a\.allowed/);
 assert.match(sql,/_mail_last_sent_at',case when a\.allowed then h\.last_sent_at end/);
 assert.doesNotMatch(sql,/security definer|coalesce\(sent_at,created_at\)/i);
});


test('after a mail-status mutation CRM clears stale selections and re-queries the current filters from page one',()=>{
 const js=read('src/crm.js'),bulk=read('src/crm-mail-bulk-permission.js');
 const refresh=js.slice(js.indexOf('async function refreshAfterMailStatusSaved()'),js.indexOf('function refreshWorkspace()'));
 assert.match(refresh,/selectRequest=null/);assert.match(refresh,/selectedCompanies\.clear\(\)/);
 assert.match(refresh,/page=1/);assert.match(refresh,/invalidateList\(\)/);
 assert.match(refresh,/return await load\(\{force:true\}\)/);
 assert.match(js,/return success&&g===generation/);
 assert.match(js,/onSaved:refreshAfterMailStatusSaved/);
 assert.match(js,/const listRefreshed=await refreshAfterMailStatusSaved\(\)/);
 assert.match(bulk,/refreshed=\(await onSaved\(\)\)!==false/);
 assert.match(bulk,/状态已保存，但列表刷新失败/);
 assert.match(bulk,/if\(skipped\)\{/);
});

test('bulk mail status RPC aggregates selected addresses once, preserves block guards, and updates by primary key',()=>{
 const sql=read('supabase/migrations/20261223073000_crm_mail_batch_save_performance.sql');
 assert.match(sql,/security invoker/);
 assert.match(sql,/p_contacts\) not between 1 and 200/);
 assert.match(sql,/p_preview boolean default true/);
 assert.match(sql,/where c.channel='邮箱' and lower\(btrim\(c.value\)\)=any\(valid_emails\)/);
 assert.match(sql,/order by c.id for update of c/);
 assert.match(sql,/address_rows as materialized/);
 assert.match(sql,/from address_rows group by email/);
 assert.match(sql,/where scope\.found/);
 assert.match(sql,/p_mode<>'stop' and f\.protected/);
 assert.match(sql,/reply_status='拒绝联系'/);
 assert.match(sql,/mail_kind like 'bounce%' /);
 assert.match(sql,/where not p_preview and r.reason is null and a.needs_change/);
 assert.match(sql,/where c.id=r.id and c.channel='邮箱'/);
 assert.match(sql,/coalesce\(nullif\(btrim\(c.mail_stop_reason\),''\),btrim\(p_reason\)\)/);
 assert.match(sql,/freight_crm_bulk_mail_permission\(/);
 assert.match(sql,/freight_crm_bulk_mail_pending\(/);
 assert.doesNotMatch(sql,/security definer|alter role|statement_timeout/i);
});

test('data audit page is protected, paginated, and exposes only a bounded read RPC',async()=>{
 const {auditRequest,auditValue,auditOperationLabel,auditDate,auditTime}=await import('../src/data-audit-model.js');
 assert.equal(auditOperationLabel('UPDATE'),'修改');
 assert.equal(auditValue(false),'否');assert.equal(auditValue(null),'—');
 assert.equal(auditDate(new Date('2026-12-22T16:30:00Z')),'2026-12-23');
 assert.equal(auditTime('2026-12-22T16:30:00Z'),'2026-12-23 00:30:00');
 const q=auditRequest({from:'2026-12-17',to:'2026-12-23',module:'邮件',operation:'UPDATE',query:'phone'},'123');
 assert.equal(q.p_to,'2026-12-24T00:00:00+08:00');
 assert.equal(q.p_before_id,'123');assert.equal(q.p_limit,50);
 assert.throws(()=>auditRequest({from:'2025-01-01',to:'2026-12-23'}),/366天/);
 const {taskURL}=await import('../src/workspace-model.js');
 assert.equal(taskURL('/data-audit.html','https://example.test'),'/data-audit.html');
 const sql=read('supabase/migrations/20261223073900_crm_data_audit_log.sql'),html=read('data-audit.html'),js=read('src/data-audit.js');
 assert.match(sql,/revoke all on schema audit_private from public,anon,authenticated/);
 assert.match(sql,/enable row level security/);
 assert.match(sql,/uid is null or not exists\(select 1 from audit_private.viewers/);
 assert.match(sql,/create trigger crm_business_audit after insert or update or delete/);
 assert.match(sql,/changed_fields,before_values,after_values/);
 assert.match(sql,/else to_jsonb\('内容不记录'::text\)/);
 assert.match(sql,/order by l.id desc limit lim\+1/);
 assert.match(sql,/actor_id,actor_kind/);
 assert.match(html,/id="audit-module"/);
 assert.match(js,/rpc\/freight_data_audit_page/);
 assert.doesNotMatch(js,/method:'(?:PATCH|DELETE)'|innerHTML/);
 assert.match(read('scripts/build.mjs'),/'data-audit.html'/);
 assert.match(read('src/nav.js'),/\['\/data-audit.html','数据变更日志'\]/);
});

test('government archives have their own direct server-side scope and role options',async()=>{
 const {crmViewFilters,crmRecentScope}=await import('../src/crm-page-model.js');
 const {companyPatch}=await import('../src/crm-bulk.js');
 const filters={role:'同行',region:'德国'};
 assert.deepEqual(crmViewFilters('government',filters),{role:'政企',region:'德国'});
 assert.deepEqual(crmViewFilters('all',filters),filters);
 assert(!crmRecentScope('government','recent',{}));
 assert(!crmRecentScope('all','recent',{role:'政企'}));
 assert.match(read('crm.html'),/href="\/crm\.html\?view=government" data-customer-view="government">政企档案/);
 assert.match(read('crm.html'),/<select id="role-filter">[^<]*(?:<option[^>]*>[^<]*<\/option>)*<option>政企<\/option>/);
 assert.match(read('crm.html'),/<select name="role">[^<]*(?:<option[^>]*>[^<]*<\/option>)*<option>政企<\/option>/);
 assert.equal(companyPatch({role:'政企'}).development_stage,'暂不开发');
 assert.equal(companyPatch({role:'同行'}).development_stage,undefined);
 assert.equal(companyPatch({role:'政企',development_stage:'开发中'}).development_stage,'开发中');
});
test('draft government SQL keeps existing marketing checks and strictly scopes new default',()=>{
 const original=read('supabase/migrations/20261224120000_manual_marketing_guard.sql').split('create or replace function mail_private.marketing_check')[1].split('$$;')[0];
 const draft=read('docs/government-role-migration-preview.sql');
 const fn=draft.split('create or replace function mail_private.marketing_check')[1].split('$$;')[0];
 const branch=" when exists(select from public.freight_companies c where c.id=x.company_id and c.role='政企')\n then '政企档案，不纳入自动营销'\n";
 assert.equal(fn.replace(branch,''),original);
 assert.match(fn,/select case\s+when exists[^\n]*role='政企'/);
 assert.match(draft,/new\.channel='邮箱' and exists[\s\S]*?c\.id=new\.company_id and c\.role='政企'/);
 assert.match(draft,/new\.email_allowed:=false/);
 assert.match(draft,/before insert on public\.freight_contacts/);
});
