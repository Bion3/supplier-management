import {installMarketingImport} from './crm-marketing-import.js';
import {installCrmWebsitePreview} from './crm-website-preview-ui.js';
import {installEnterpriseGroup} from './enterprise-group.js';
import {crmLocationFilters,installCrmLocationFilter} from './crm-location-filter.js';
import {loadCountryCatalog} from './country-loader.js';
import {countryCatalog,locationLabel,onCountryChange} from './country-catalog.js';
const countriesRequest=loadCountryCatalog();
import {contactAddedRange,contactAddedLabel} from './crm-contact-dates.js';
import {companyDirectoryTypes} from './crm-directories.js';
import {crmFilterFields,crmViewFilters,mergeRows,pageRequest,pageCount,compactCrmFilters,crmRecentScope,crmLastSentLabel} from './crm-page-model.js';
import {mailContent} from './mail-content.js';
import {openCrmInlineMail,installCrmInlineMail} from './crm-inline-mail.js';
import {installDirectDevelopment,contactGapIndex,contactSource} from './crm-development.js';
import {contactColumns} from './list-filters.js';
import {installMailVerification} from './mail-verification.js';

import {installCrmBulk} from './crm-bulk.js';
import {installCrmMailBulkPermission} from './crm-mail-bulk-permission.js';
import {createPager} from './pagination.js';
import {login,logout,currentUser,cloudRequest,syncAuthShell,workspaceToken} from './cloud.js';
import {developmentStages,companyStage,companySourceTypes,latestFollowups,validateCompany,validateContact,chinaDate,initialContacts} from './crm-model.js';
const $=id=>document.getElementById(id);
installCrmInlineMail();
const openEnterpriseGroup=installEnterpriseGroup();
$('open-enterprise-group').onclick=()=>{const c=companies.find(row=>row.id===selected);if(c)openEnterpriseGroup('customer',c.id,c.company_name);};
async function addCustomerSupplier(company, button){
 if(!window.confirm('将「'+company.company_name+'」加入供应商？原客户资料会保留。'))return;
 button.disabled=true;
 try{
  const result=await cloudRequest('rpc/add_crm_customer_as_supplier',{method:'POST',body:JSON.stringify({p_company_id:company.id})});
  if(result==='added'||result==='existing'){
   button.textContent=result==='added'?'已加为供应商':'供应商已存在';
   $('notice').textContent=result==='added'?'已新增供应商（待评估），原客户资料未修改。':'已有同名或关联供应商，未重复新增或覆盖。';
   return;
  }
  throw Error(result==='invalid_name'?'公司名称无法用于新增供应商。':'客户不存在或无权访问。');
 }catch(e){$('notice').textContent=e.message;button.disabled=false;}
}
function writeMail(ids){try{openCrmInlineMail(ids);}catch(error){$('notice').textContent=error.message;}}
let companies=[],contacts=[],shipments=[],followups=[],page=1,selected=null,editingCompany=null,editingCompanyVersion=null,editingContact=null,generation=0,detailGeneration=0,selectedCompanies=new Set(),filteredCompanies=[],pageCompanies=[];
const sourceQuery=new URLSearchParams(location.search).get('source');if([...$('source-filter').options].some(o=>o.value===sourceQuery))$('source-filter').value=sourceQuery;
const directoryQuery=new URLSearchParams(location.search).get('directory')?.toUpperCase();if(['ENF','WCA','WIFFA'].includes(directoryQuery))$('directory-filter').value=directoryQuery;
const requestedView=new URLSearchParams(location.search).get('view');
const customerView=['key','peers','government'].includes(requestedView)?requestedView:'all';
const peerView=customerView==='peers',keyView=customerView==='key',governmentView=customerView==='government';
let companyDateScope=sourceQuery||directoryQuery?'all':'recent';
$('company-time-controls').hidden=customerView!=='all';
document.body.dataset.customerView=customerView;
document.querySelector(`[data-customer-view="${customerView}"]`).setAttribute('aria-current','page');
if(keyView){
 document.querySelector('.heading h1').textContent='重点客户';
 document.querySelector('.heading p:last-child').textContent='集中查看标为重点的客户与跟进计划。';
 document.title='重点客户 · 国际物流管理系统';
 $('apply-filters').textContent='重新加载';
}
if(peerView){$('role-filter').value='同行';$('role-filter').disabled=true;document.querySelector('.heading h1').textContent='同行客户';document.title='同行客户 · 国际物流管理系统';document.querySelector('.heading p:last-child').textContent='统一维护货代、铁路、仓储、拖车及海外物流同行，筛选联系方式并记录跟进。';}
if(governmentView){$('role-filter').value='政企';$('role-filter').disabled=true;document.querySelector('.heading h1').textContent='政企档案';document.title='政企档案 · 国际物流管理系统';document.querySelector('.heading p:last-child').textContent='独立维护政府机构、领馆及政企联系人。不纳入自动营销。';$('marketing-selected').hidden=true;}
const websitePreview=installCrmWebsitePreview({selected:async()=>{const ids=[...selectedCompanies].slice(0,50);await ensureIds(ids);const byId=new Map(companies.map(c=>[c.id,c]));return ids.map(id=>byId.get(id)).filter(Boolean);}});
let priorityView='',listIds=[],listTotal=0,stats=null,facets=null,statsRequest=0,loading=false,listController;
const lowerPriority=c=>c._lower_priority===true;
let statsLoading=false,statsLoadedAt=0,statsRetryAfter=0,verificationScope=null;let gaps=new Map();let size=30;let pendingOpen=new URLSearchParams(location.search).get('company');
for(const id of ['stage-filter','company-stage']){if(id==='stage-filter')$(id).append(new Option('全部阶段',''));for(const value of developmentStages)$(id).append(new Option(value,value));}
const pager=createPager('prev','next',(value,newSize)=>{page=value-0;size=newSize;load();},30);
async function all(table,order='id.asc',columns='*'){
 const result=[];
 for(let offset=0;;offset+=500){const rows=await cloudRequest(`${table}${table.includes('?')?'&':'?'}select=${columns}&order=${order}&limit=500&offset=${offset}`);result.push(...rows);if(rows.length<500)return result;}
}
function authUI(){syncAuthShell();}
function filters(){const value=Object.fromEntries(Object.entries(crmFilterFields).map(([key,id])=>[key,$(id).value.trim()]));const scoped=crmViewFilters(customerView,{...value,...crmLocationFilters($('region-country-filter').value,$('region-filter').value),priority:priorityView,...contactAddedRange($('contact-added-filter').value,$('contact-added-date').value)});return {...scoped,...(crmRecentScope(customerView,companyDateScope,scoped)?{_recent:true}:{})};}
const rpcPage=(body,signal)=>{
 const {_recent,...actual}=body.p_filters||{};
 return cloudRequest('rpc/'+(actual.business_region?'freight_crm_business_page':_recent?'freight_crm_recent_workspace':'freight_crm_page'),{method:'POST',body:JSON.stringify({...body,p_filters:compactCrmFilters(actual)}),signal});
};
function syncTimeScope(current){
 if(customerView!=='all')return;
 const forcesAll=Boolean(current.role==='政企'||current.query||current.business_region||current.mail_state||current.mail_sent||current.due||current.contact_added_from||current.contact_added_to);
 $('company-recent').setAttribute('aria-pressed',String(!!current._recent));
 $('company-recent').disabled=forcesAll;
 $('company-all-dates').setAttribute('aria-pressed',String(!current._recent));
 $('company-time-summary').textContent=current.role==='政企'?'按政企分类查全库':current.query?'当前为跨日期搜索':current.mail_state||current.mail_sent?'按邮件状态或发送时间筛选全部日期':current.due||current.contact_added_from?'当前按跟进或联系方式日期查全库':current._recent?'按客户建档日期 · 北京时间':'当前显示不限建档日期';
}
function absorb(data){const ids=new Set((data.companies||[]).map(c=>c.id)),oldContacts=new Map(contacts.map(c=>[c.id,c]));companies=mergeRows(companies,data.companies||[]);contacts=[...contacts.filter(c=>!ids.has(c.company_id)),...(data.contacts||[]).map(c=>({...oldContacts.get(c.id),...c}))];followups=[...followups.filter(c=>!ids.has(c.company_id)),...(data.followups||[])];}
let statsRefreshPending=false,statsKey='';
async function loadStats(force=false){
 const user=currentUser()?.id,now=Date.now(),recent=!!filters()._recent,key=recent?'recent':'all';
 if(statsKey!==key){statsKey=key;stats=null;statsLoadedAt=0;statsRetryAfter=0;renderStats();if(statsLoading){statsRefreshPending=true;return;}}
 // A stats query aggregates the whole CRM; avoid duplicate refreshes and retry storms.
 if(force)statsLoadedAt=0;
 if(user&&force&&statsLoading)statsRefreshPending=true;
 if(!user||statsLoading||now<statsRetryAfter||(!force&&stats&&now-statsLoadedAt<120000))return;
 const request=++statsRequest;statsLoading=true;
 try{
  const data=await rpcPage({p_filters:{...crmViewFilters(customerView),...(recent?{_recent:true}:{})},p_mode:'stats'});
  if(user!==currentUser()?.id||request!==statsRequest||statsKey!==key)return;
  stats=data;statsLoadedAt=Date.now();statsRetryAfter=0;renderStats();
 }catch(e){
  if(user!==currentUser()?.id||request!==statsRequest||statsKey!==key)return;
  statsRetryAfter=Date.now()+60000;
  if(!stats)renderStats();
 }finally{if(request===statsRequest){statsLoading=false;if(statsRefreshPending){statsRefreshPending=false;void loadStats(true);}}}
}
let facetRequest=null,facetsVersion=0,facetRetryAfter=0;
function invalidateFacets(){facets=null;facetsVersion++;facetRetryAfter=0;facetRequest?.controller.abort();facetRequest=null;}
async function loadFacets(){
 const user=currentUser()?.id;
 if(keyView||facets||!user||facetRequest||loading||Date.now()<facetRetryAfter)return;
 const controller=new AbortController(),version=facetsVersion;facetRequest={controller,version};
 const p_filters=compactCrmFilters(crmViewFilters(customerView));
 try{
  let data;
  try{data=await cloudRequest('rpc/freight_crm_facets_v2',{method:'POST',signal:controller.signal,body:JSON.stringify({p_filters})});}
  catch(error){if(!['PGRST202','42883'].includes(error.code)&&!/could not find the function.*freight_crm_facets_v2/i.test(error.message))throw error;data=await rpcPage({p_filters,p_mode:'facets'},controller.signal);}
  if(user!==currentUser()?.id||version!==facetsVersion)return;
  facets=data;fillOwners();fillGroups();fillMailGroups();
 }catch(e){
  if(e.name==='AbortError'||version!==facetsVersion||user!==currentUser()?.id)return;
  facetRetryAfter=Date.now()+2000;
  if(!loading)$('notice').textContent='分组筛选读取失败，可重新展开重试：'+e.message;
 }finally{if(facetRequest?.version===version)facetRequest=null;}
}

document.querySelector('.crm-filters').addEventListener('toggle',e=>{if(e.target.open)loadFacets();});
let listCurrent=false,selectionFilterKey=null,selectRequest=null;
function syncSelectionScope(currentFilters){
 const key=JSON.stringify(currentFilters);
 if(key===selectionFilterKey)return;
 selectionFilterKey=key;
 selectedCompanies.clear();
 for(const box of $('rows').querySelectorAll('input[type="checkbox"]'))box.checked=false;
}
function syncListAvailability(){
 const disabled=!listCurrent||selectRequest?.generation===generation;
 $('select-filtered').disabled=disabled||!listTotal;
 $('company-select-page').disabled=disabled||!listIds.length;
 for(const box of $('rows').querySelectorAll('input[type="checkbox"]'))box.disabled=disabled;
 $('count').textContent=listCurrent?'筛选匹配 '+listTotal+' 家':listIds.length?'上次结果 '+listTotal+' 家':'等待筛选结果';
}
function invalidateList(currentFilters=filters()){listCurrent=false;syncSelectionScope(currentFilters);syncCompanySelection();}
function filterProgress(message){
 $('filter-progress').textContent=message;
 const n=[...document.querySelectorAll('.crm-filter-group input,.crm-filter-group select')].filter(el=>!el.disabled&&el.value.trim()&&!(el.id==='contact-added-date'&&$('contact-added-filter').value!=='date')).length;
 $('advanced-filter-summary').textContent=n?'更多筛选（已选 '+n+' 项）':'更多筛选';
}
let listReadKey=null;
async function load({force=false}={}){
 const currentFilters=filters(),key=JSON.stringify([compactCrmFilters(currentFilters),page,size,currentUser()?.id]);syncTimeScope(currentFilters);
 if(!force&&loading&&listReadKey===key)return false;
 invalidateList(currentFilters);
 if(!currentUser()){filterProgress('请先登录');return false;}
 listController?.abort();listController=new AbortController();const controller=listController;
 const g=++generation;loading=true;listReadKey=key;
 filterProgress('正在查询…');
 const slow=setTimeout(()=>{if(g===generation&&loading)filterProgress('仍在查询，请稍候…');},4000);$('add-company').disabled=false;$('notice').textContent='正在读取第 '+page+' 页…';
 let success=false;
 try{const data=await rpcPage(pageRequest(currentFilters,page,size),controller.signal);if(g!==generation)return false;const pages=pageCount(data.total,size);if(page>pages){page=pages;return load();}
  absorb(data);listIds=data.companies.map(c=>c.id);listTotal=data.total;listCurrent=true;render();success=true;
  filterProgress(listTotal?'筛选完成':'暂无匹配客户');$('notice').textContent='已加载本页 '+listIds.length+' 家，共 '+listTotal+' 家。';if(pendingOpen){const id=pendingOpen;pendingOpen=null;openDetail(id);}
 }
 catch(e){if(g!==generation||e.name==='AbortError')return false;filterProgress(listIds.length?'查询失败，当前为上次结果。请重新加载。':'查询失败，请重新加载。');$('notice').textContent=(listIds.length?'更新失败，保留上次列表：':'客户暂未加载成功，请重试：')+e.message;authUI();}
 finally{clearTimeout(slow);if(g===generation){loading=false;listReadKey=null;if(success){if(document.querySelector('.crm-filters').open)void loadFacets();if(!stats||statsKey!==(currentFilters._recent?'recent':'all'))setTimeout(()=>{if(g===generation&&!loading)void loadStats();},180);}}}
 return success&&g===generation;
}
// A permission change may affect other customer records sharing an address.
// Discard the old selection and re-run the current filters against the server.
async function refreshAfterMailStatusSaved(){
 selectRequest=null;
 selectedCompanies.clear();
 page=1;
 invalidateFacets();
 invalidateList();
 return await load({force:true});
}
function refreshWorkspace(){render();invalidateFacets();load({force:true}).then(()=>loadStats());}
function markFiltersPending(){syncTimeScope(filters());invalidateList();filterProgress('筛选已修改，请点应用筛选。');++generation;loading=false;listReadKey=null;listController?.abort();}
async function ensureIds(ids){const user=currentUser()?.id;for(let i=0;i<ids.length;i+=500){const data=await rpcPage(pageRequest({},1,500,{p_ids:ids.slice(i,i+500)}));if(user!==currentUser()?.id)throw Error('账号已切换，请重新操作');absorb(data);$('notice').textContent='准备操作资料 '+Math.min(i+500,ids.length)+' / '+ids.length+' 家…';}}
async function selectedData(){await ensureIds([...selectedCompanies]);}
async function matchingIds(custom=filters()){const user=currentUser()?.id;const data=await rpcPage({p_filters:custom,p_mode:'ids'});if(user!==currentUser()?.id)throw Error('账号已切换，请重新操作');return data.ids;}
async function selectMatching(){
 if(!listCurrent||selectRequest?.generation===generation)return;
 const request={generation};
 selectRequest=request;
 syncCompanySelection();
 try{
  const ids=new Set(await matchingIds(JSON.parse(selectionFilterKey)));
  if(selectRequest!==request||request.generation!==generation)return;
  selectedCompanies.clear();
  if(ids.size!==listTotal||listIds.some(id=>!ids.has(id))){
   await load();
   if(listCurrent&&generation===request.generation+1)$('notice').textContent='筛选结果已变化，请核对刷新后的数量，再重新全选。';
   return;
  }
  for(const id of ids)selectedCompanies.add(id);
  render();
  $('notice').textContent='已选中当前筛选的全部 '+ids.size+' 家。';
 }catch(e){
  if(selectRequest===request&&request.generation===generation)$('notice').textContent=e.message;
 }finally{
  if(selectRequest===request)selectRequest=null;
  syncCompanySelection();
 }
}

function td(text){const el=document.createElement('td');el.textContent=text??'—';return el;}
function paragraph(text){const el=document.createElement('p');el.textContent=text;return el;}
function btn(text,action){const b=document.createElement('button');b.type='button';b.className='secondary';b.textContent=text;b.addEventListener('click',action);return b;}
function viewCompanies(){return peerView?companies.filter(c=>c.role==='同行'):companies;}
function renderStats(){
 $('crm-stats-scope').textContent=!stats&&statsRetryAfter>Date.now()?'统计暂不可用，客户列表和筛选仍可使用。':statsKey==='recent'?'统计范围：近 30 天新建档客户；老客户待办点「查看全部待跟进」。':'统计范围：'+(customerView==='all'?'不限建档日期':'当前客户板块');
 renderQuickViews();
 $('development-count').textContent=stats?.stages?.['待开发']??'—';$('key-count').textContent=stats?.key??'—';$('total').textContent=stats?.total??'—';$('pending').textContent=stats?.pending??'—';$('due-count').textContent=stats?.due??'—';
}
function render(){
 if(peerView||governmentView)$('role-filter').value=governmentView?'政企':'同行';
 renderStats();
 const byId=new Map(companies.map(c=>[c.id,c])),visible=listIds.map(id=>byId.get(id)).filter(Boolean),
  ids=new Set(listIds),visibleContacts=contacts.filter(row=>ids.has(row.company_id)),latest=latestFollowups(followups.filter(row=>ids.has(row.company_id))),today=chinaDate(),
  currentFilters=filters(),pages=pageCount(listTotal,size);
 gaps=contactGapIndex(visible,visibleContacts);
 $('count').textContent=`共 ${listTotal} 家`;$('rows').replaceChildren();
 const byCompany=new Map();for(const c of visibleContacts){const list=byCompany.get(c.company_id)||[];list.push(c);byCompany.set(c.company_id,list);}
 filteredCompanies=visible;pageCompanies=visible;for(const c of pageCompanies){
  const tr=document.createElement('tr'),name=td(''),title=btn(c.company_name,()=>openDetail(c.id));title.className='crm-company-link';title.title=c.company_name;name.className='crm-identity';name.append(title);const meta=document.createElement('small');meta.textContent=(c.role||'待核实')+' · '+companySourceTypes(c).join(' / ');name.append(meta);if(c.created_at){const created=document.createElement('small');created.textContent='建档 · '+chinaDate(new Date(c.created_at));name.append(created);}const addedLabel=contactAddedLabel(c.contact_added_dates,currentFilters);if(addedLabel){const badge=document.createElement('small');badge.className='crm-directory-tag';badge.textContent=addedLabel;name.append(badge);}for(const value of companyDirectoryTypes(c)){const tag=keyView?document.createElement('small'):btn(value,()=>{$('directory-filter').value=value;page=1;load();});tag.className='crm-directory-tag';if(keyView)tag.textContent=value;else tag.setAttribute('aria-label','筛选 '+value+' 名录');name.append(tag);}
  const candidates=byCompany.get(c.id)||[],info=contactColumns(candidates.filter(c=>c.channel!=='邮箱'||c.status!=='失效'));
  const route=td(c.current_routes||(c.historical_routes||[]).slice(0,2).join('\n')||'待补充');if(!c.current_routes){const note=document.createElement('small');note.textContent='历史线路';route.append(note);}
  const next=latest.get(c.id)?.next_date,action=td('');action.append(btn('查看 / 跟进',()=>openDetail(c.id)),btn('写邮件',()=>writeMail([c.id])));const supplierButton=btn('加为供应商',()=>addCustomerSupplier(c,supplierButton));action.append(supplierButton);const outcome=document.createElement('small');outcome.className='crm-gap';outcome.textContent=({uncollected:'未采集 · 可首次补全',running:'排队 / 采集中',collected:'已采集 · 获得新联系方式',checked:'已检查 · 暂无新增',failed:'采集失败 · 待处理',no_website:'无可用补全来源'})[c._enrichment_state]||'';name.append(outcome);const gap=gaps.get(c.id);if(gap.email||gap.phone){const hint=document.createElement('small');hint.className='crm-gap';hint.textContent=(lowerPriority(c)?'已有补全记录 · ':'')+[gap.email?'缺邮箱':'',gap.phone?'缺电话':''].filter(Boolean).join(' / ');name.append(hint);const complete=btn(contactSource(c)?'补全联系方式':'添加联系方式',()=>directDevelopment.complete(c,complete));action.append(complete,btn('补全预览',()=>websitePreview.open([c])));}
  const choose=td(''),checkbox=document.createElement('input');checkbox.type='checkbox';checkbox.checked=selectedCompanies.has(c.id);checkbox.setAttribute('aria-label','选择 '+c.company_name);checkbox.onchange=()=>{if(!listCurrent)return;checkbox.checked?selectedCompanies.add(c.id):selectedCompanies.delete(c.id);syncCompanySelection();};choose.append(checkbox);const classification=td(''),stage=document.createElement('select');stage.className='crm-stage-select';stage.setAttribute('aria-label',c.company_name+' 开发阶段');for(const value of developmentStages)stage.append(new Option(value,value));stage.value=companyStage(c);stage.onchange=()=>quickPatch(c,{development_stage:stage.value},stage);const focus=btn(c.is_key_customer?'★ 重点关注':'☆ 设为重点',()=>quickPatch(c,{is_key_customer:!c.is_key_customer},focus));focus.classList.toggle('is-key',!!c.is_key_customer);focus.setAttribute('aria-pressed',String(!!c.is_key_customer));classification.append(stage,focus);const geo=td(locationLabel(c.region)||'待补充'),industry=document.createElement('small');industry.textContent=c.industry||'行业待补充';geo.append(industry);const contact=td('');for(const [label,value] of [['联系人',info.names],['邮箱',info.email],['电话',info.phone],['微信',info.wechat]])if(value){const line=document.createElement('div');line.className='crm-contact-line';line.textContent=label+'：'+value;line.title=value;contact.append(line);}if(!contact.children.length)contact.textContent='待补充';const mailSummary=td('');mailSummary.className='crm-mail-summary';if(c._mail_contact_reason){const mark=btn(c._mail_contact_reason,()=>openDetail(c.id));mark.className='crm-mail-state-badge';mark.dataset.state=c._mail_contact_reason;mark.title='邮件状态：'+c._mail_contact_reason;mark.setAttribute('aria-label','邮件状态：'+c._mail_contact_reason+'，查看客户档案');mailSummary.append(mark);}const sent=crmLastSentLabel(c),sentLabel=document.createElement('small');sentLabel.className='crm-last-sent';sentLabel.textContent=sent.text;sentLabel.title=sent.title;sentLabel.setAttribute('aria-label',sent.title);mailSummary.append(sentLabel);const plan=td(next?next+(next<today?' · 逾期':''):'未安排');if(next&&next<=today)plan.classList.add('crm-due');const state=document.createElement('small');state.textContent=c.status;state.setAttribute('aria-label','档案状态：'+c.status);state.className='crm-record-status';state.dataset.status=c.status;plan.append(state);tr.append(choose,name,classification,geo,td(c.owner||'未分配'),contact,mailSummary,route,plan,action);$('rows').append(tr);
 }
 $('empty').hidden=visible.length>0;$('empty').textContent=generation?'没有符合条件的公司。':'正在加载客户…';
 pager.update(listTotal,page);$('page').textContent=`${page} / ${pages}`;$('prev').disabled=page<=1;$('next').disabled=page>=pages;syncCompanySelection();
}
const bounceLabels={bounce_invalid:'地址无效',bounce_policy:'策略拦截',bounce_dns:'域名异常',bounce_temporary:'临时退信',bounce_review:'退信待核实'};
let mailPermissions=new Map(),mailPermissionsError='',mailPermissionContact=null;
async function loadContactMailPermissions(companyId,detailVersion){
 try{
  const [rows,states]=await Promise.all([cloudRequest('rpc/freight_crm_mail_permissions',{method:'POST',body:JSON.stringify({p_company_id:companyId})}),cloudRequest('rpc/freight_crm_mail_contact_states',{method:'POST',body:JSON.stringify({p_ids:[companyId]})})]);const stateById=new Map(states.map(row=>[row.contact_id,row.mail_state]));
  if(detailVersion!==detailGeneration||selected!==companyId)return;
  mailPermissions=new Map(rows.map(row=>[row.contact_id,{...row,mail_state:stateById.get(row.contact_id)}]));
  mailPermissionsError='';
 }catch(error){
  if(detailVersion!==detailGeneration||selected!==companyId)return;
  mailPermissionsError=error.message;
 }
 renderDetail();
}
function appendContactMailPermission(card,contact){
 const info=mailPermissions.get(contact.id);
 if(info){
  const state=info.mail_state||'待确认';
  const why=info.stop_reason||bounceLabels[info.bounce_kind]||({待确认:'尚未确认业务联系许可',邮箱异常:'地址失效或格式、域名异常',停止联系:'明确停发或同地址权限冲突'})[state];
  if(why){
   const details=document.createElement('details'),summary=document.createElement('summary');
   summary.textContent=state;summary.className='crm-mail-state-badge';summary.dataset.state=state;details.append(summary,paragraph(why));card.append(details);
  }else card.append(paragraph(state));
  if(info.bounce_reason){
   const details=document.createElement('details'),summary=document.createElement('summary');
   summary.textContent='最近退信 · '+(bounceLabels[info.bounce_kind]||'待核实');
   details.append(summary,paragraph(info.bounce_reason));card.append(details);
  }
  if(contact.mail_dns_result==='invalid')card.append(paragraph('邮箱核实：格式或收信域名异常，请检查地址。'));
 }else card.append(paragraph(mailPermissionsError?'邮件联系状态读取失败，请重新打开客户档案。':'正在读取邮件联系状态…'));
 const edit=btn('修改邮件状态',()=>{
  mailPermissionContact={id:contact.id,companyId:selected,detailVersion:detailGeneration};
  $('mail-permission-address').textContent=contact.value;
  $('mail-permission-value').value=info.mail_state==='可联系'?'yes':info.mail_state==='待确认'?'pending':'no';
  $('mail-stop-reason').value=info.stop_reason||'';
  $('mail-permission-error').textContent='';
  updateMailPermissionForm();
  $('mail-permission-editor').showModal();
 });
 edit.disabled=!info;card.append(edit);
}
function updateMailPermissionForm(){
 const stop=$('mail-permission-value').value==='no';
 $('mail-stop-reason-label').hidden=!stop;
 $('mail-stop-reason').required=stop;
}
$('mail-permission-value').addEventListener('change',updateMailPermissionForm);
$('mail-permission-form').addEventListener('submit',async event=>{
 event.preventDefault();
 const contact=mailPermissionContact,saveButton=$('save-mail-permission');
 if(!contact||saveButton.disabled||contact.detailVersion!==detailGeneration||contact.companyId!==selected)return;
 saveButton.disabled=true;$('close-mail-permission').disabled=true;$('mail-permission-error').textContent='';
 try{
  const mode=$('mail-permission-value').value,allowed=mode==='yes';
  if(mode==='pending'){
   const address=$('mail-permission-address').textContent.trim().toLowerCase();
   const result=await cloudRequest('rpc/freight_crm_bulk_mail_pending',{method:'POST',body:JSON.stringify({p_contacts:[{id:contact.id,email:address}],p_preview:false})});
   if(result.skipped?.[address]&&result.skipped[address]!=='状态已一致')throw Error(result.skipped[address]);
  }else await cloudRequest('rpc/freight_crm_set_mail_permission',{method:'POST',body:JSON.stringify({p_contact_id:contact.id,p_allowed:allowed,p_reason:allowed?null:$('mail-stop-reason').value.trim()})});
  // The save is committed. Refresh the list regardless of a later detail reload.
  $('mail-permission-error').textContent='邮件状态已保存，正在刷新筛选列表…';
  const listRefreshed=await refreshAfterMailStatusSaved();
  $('mail-permission-editor').close();
  const listNotice=listRefreshed?'邮件状态已保存，筛选列表及数量已刷新。':'邮件状态已保存，但列表刷新未成功，请重新应用筛选。';
  $('notice').textContent=listNotice;
  // Detail refresh is independent: a failed detail request must not hide the
  // successful mutation or prevent the filtered list from being refreshed.
  if(contact.detailVersion===detailGeneration&&selected===contact.companyId){
   try{
    const refreshed=await all('freight_contacts?company_id=eq.'+encodeURIComponent(contact.companyId));
    if(contact.detailVersion===detailGeneration&&selected===contact.companyId){
     contacts=[...contacts.filter(c=>c.company_id!==contact.companyId),...refreshed];
     await loadContactMailPermissions(contact.companyId,contact.detailVersion);
    }
   }catch(error){$('followup-error').textContent='状态已保存，详情刷新失败：'+error.message;}
  }
 }catch(error){$('mail-permission-error').textContent=error.message;}
 finally{saveButton.disabled=false;$('close-mail-permission').disabled=false;}
});
$('mail-permission-editor').addEventListener('cancel',event=>{if($('save-mail-permission').disabled)event.preventDefault();});
function renderDetail(){
 const c=companies.find(x=>x.id===selected);if(!c)return;
 $('detail-title').textContent=c.company_name;$('detail-note').textContent=[`开发阶段：${companyStage(c)} · ${c.is_key_customer?'★ 重点关注':'普通客户'} · 来源：${companySourceTypes(c).join(' / ')}`,`名录分类：${companyDirectoryTypes(c).join(' / ')||'其他来源'}`,`状态：${c.status} · 角色：${c.role} · 负责人：${c.owner||'未分配'}`,`当前需求：${c.current_routes||'待核实'}`,`地址：${(c.addresses||[]).join('； ')||'待补充'}`,c.notes].filter(Boolean).join('\n');
 $('contacts').replaceChildren();for(const contact of contacts.filter(x=>x.company_id===selected)){
  const card=document.createElement('div');card.className='contact-card';card.append(paragraph(`${contact.name||'姓名待补充'} · ${contact.channel}：${contact.value}\n${contact.context||''} · ${contact.status}`),btn(mailPermissions.get(contact.id)?.bounce_kind?'更换邮箱':'编辑',()=>openContact(contact)));if(contact.channel==='邮箱'&&contact.value?.trim())appendContactMailPermission(card,contact);$('contacts').append(card);
 }if(!$('contacts').children.length)$('contacts').append(paragraph('暂无联系方式。'));
 $('followups').replaceChildren();for(const f of followups.filter(x=>x.company_id===selected).sort((a,b)=>b.created_at.localeCompare(a.created_at))){const card=document.createElement('div');card.className='followup-card';card.append(paragraph(`${new Date(f.created_at).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'})}：${f.result}`),paragraph(`下一步：${f.next_action||'未安排'} · 下次联系：${f.next_date||'未安排'}`));$('followups').append(card);}
 $('history').replaceChildren();for(const s of shipments.filter(x=>x.company_id===selected).sort((a,b)=>(b.train_date||'').localeCompare(a.train_date||''))){const tr=document.createElement('tr');tr.append(td(s.train_date),td(s.origin),td(s.destination),td(s.container_type),td(s.container_quantity));$('history').append(tr);}
}
async function openDetail(id){
 mailPermissions=new Map();mailPermissionsError='';
 selected=id;$('portal-account-panel').open=false;$('portal-created-password').textContent='';$('portal-account-email').value='';$('portal-account-members').replaceChildren();$('portal-account-status').textContent='展开后读取。';
 $('edit-company').disabled=true;$('add-contact').disabled=true;$('open-enterprise-group').disabled=true;const dg=++detailGeneration;void loadContactMailPermissions(id,dg);loadMailTimeline(id,dg);$('followup-form').reset();$('followup-error').textContent='正在读取客户详情…';$('detail-title').textContent='正在读取…';$('detail-note').textContent='';for(const id of ['contacts','followups','history'])$(id).replaceChildren();$('sources').textContent='正在读取来源…';if(!$('detail').open)$('detail').showModal();
 try{const full=await cloudRequest('freight_companies?id=eq.'+encodeURIComponent(id)+'&select=*&limit=1');if(dg!==detailGeneration||selected!==id)return;if(!full.length)throw Error('客户不存在或无权访问');companies=mergeRows(companies,full);$('edit-company').disabled=false;$('add-contact').disabled=false;$('open-enterprise-group').disabled=false;$('followup-error').textContent='';renderDetail();const detailResults=await Promise.allSettled([all('freight_contacts?company_id=eq.'+encodeURIComponent(id)),all('freight_followups?company_id=eq.'+encodeURIComponent(id),'created_at.desc,id.desc'),all('freight_shipments?company_id=eq.'+encodeURIComponent(id))]);if(dg!==detailGeneration||selected!==id)return;for(const [i,result] of detailResults.entries()){if(result.status==='fulfilled'){if(i===0)contacts=[...contacts.filter(c=>c.company_id!==id),...result.value];if(i===1)followups=[...followups.filter(c=>c.company_id!==id),...result.value];if(i===2)shipments=[...shipments.filter(c=>c.company_id!==id),...result.value];}else $('followup-error').textContent='部分详情读取失败：'+result.reason.message;}renderDetail();const rows=await cloudRequest(`freight_sources?company_id=eq.${encodeURIComponent(id)}&select=*&order=sheet.asc,row_number.asc`);if(dg!==detailGeneration||selected!==id)return;$('sources').replaceChildren();appendAcquisitionSources(companies.find(c=>c.id===id));for(const r of rows){const details=document.createElement('details'),summary=document.createElement('summary');summary.textContent=`${r.source_filename} · ${r.sheet}!${r.row_number}`;details.append(summary,paragraph(Object.entries(r.raw).map(([k,v])=>`${k}：${v}`).join('\n')));$('sources').append(details);}if(!rows.length&&!$('sources').children.length)$('sources').textContent='手动新增档案，无导入来源。';}
 catch(e){if(dg===detailGeneration)$('sources').textContent=e.message;}
}
function openCompany(c){editingCompany=c?.id||null;editingCompanyVersion=c?.updated_at||null;$('company-form').reset();if(peerView&&!c)$('company-form').elements.namedItem('role').value='同行';if(keyView&&!c)$('company-form').elements.namedItem('is_key_customer').value='true';if(governmentView&&!c){$('company-form').elements.namedItem('role').value='政企';$('company-stage').value='暂不开发';}$('initial-contact-rows').replaceChildren();$('initial-contacts').hidden=!!c;if(!c)addInitialContact();$('company-error').textContent='';$('company-title').textContent=c?'编辑公司档案':'新增公司';if(c)for(const key of ['company_name','status','role','region','owner','industry','current_routes','notes','addresses','development_stage','is_key_customer'])$('company-form').elements.namedItem(key).value=key==='addresses'?(c.addresses||[]).join('\n'):key==='development_stage'?companyStage(c):key==='is_key_customer'?String(!!c.is_key_customer):c[key]||'';$('company-editor').showModal();}
function addInitialContact(){
 const row=document.createElement('fieldset');row.className='contact-card';const legend=document.createElement('legend');legend.textContent='联系人';row.append(legend);const fields=document.createElement('div');fields.className='fields';
 for(const [key,title,type] of [['name','姓名','text'],['email','邮箱','email'],['phone','电话','tel'],['wechat','微信','text'],['context','备注 / 来源','text']]){const label=document.createElement('label');label.textContent=title;const input=document.createElement('input');input.dataset.field=key;input.type=type;input.maxLength=key==='name'?120:500;label.append(input);fields.append(label);}
 const label=document.createElement('label');label.textContent='有效性';const status=document.createElement('select');status.dataset.field='status';for(const text of ['有效','待核实','失效']){const o=document.createElement('option');o.textContent=text;status.append(o);}label.append(status);fields.append(label);row.append(fields,btn('移除联系人',()=>row.remove()));$('initial-contact-rows').append(row);
}
$('add-initial-contact').addEventListener('click',addInitialContact);
$('company-form').elements.namedItem('role').addEventListener('change',event=>{if(event.target.value==='政企'&&$('company-stage').value==='待开发')$('company-stage').value='暂不开发';});
function readInitialContacts(){return initialContacts([...$('initial-contact-rows').children].map(row=>Object.fromEntries([...row.querySelectorAll('[data-field]')].map(input=>[input.dataset.field,input.value]))));}
function openContact(c){editingContact=c?.id||null;$('contact-form').reset();$('contact-error').textContent='';if(c)for(const key of ['name','channel','value','context','status'])$('contact-form').elements.namedItem(key).value=c[key]||'';syncNewContactMailDefault();$('contact-editor').showModal();}
function syncNewContactMailDefault(){const note=$('new-contact-mail-default');note.hidden=!!editingContact||$('contact-form').elements.namedItem('channel').value!=='邮箱';note.textContent=companies.find(c=>c.id===selected)?.role==='政企'?'政企邮箱默认不允许发送。已核实联系许可后可手动调整邮件状态。':'手动新建邮箱默认允许业务联系，邮箱有效性单独核实。';}
$('contact-form').elements.namedItem('channel').addEventListener('change',syncNewContactMailDefault);
async function save(table,data,id){const rows=await cloudRequest(table+(id?`?id=eq.${encodeURIComponent(id)}`:''),{method:id?'PATCH':'POST',headers:{Prefer:'return=representation'},body:JSON.stringify(data)});if(rows.length!==1)throw Error('保存未成功，请检查账号权限。');return rows[0];}
function formHandler(id,error,fn){$(id).addEventListener('submit',async e=>{e.preventDefault();const b=e.currentTarget.querySelector('[type=submit]');b.disabled=true;$(error).textContent='';try{await fn(Object.fromEntries(new FormData(e.currentTarget)));}catch(err){$(error).textContent=err.message;}finally{b.disabled=false;}});}
formHandler('login-form','login-error',async()=>{await login($('login-email').value,$('login-password').value);$('login-password').value='';authUI();await load();});
formHandler('company-form','company-error',async data=>{const value=validateCompany(data);if(companies.some(c=>c.id!==editingCompany&&c.company_name===value.company_name))throw Error('已有同名公司，请打开现有档案。');let saved;if(editingCompany){if(!editingCompanyVersion)throw Error('缺少档案版本，请重新打开后再保存。');
 const path='freight_companies?id=eq.'+encodeURIComponent(editingCompany)+'&updated_at=eq.'+encodeURIComponent(editingCompanyVersion);
 const rows=await cloudRequest(path,{method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify(value)});
 if(rows.length!==1)throw Error('档案已更新或不可编辑。当前输入已保留，请复制需要保留的内容，再重新打开最新档案。');
 saved=rows[0];}else{const initial=readInitialContacts().map(c=>({id:crypto.randomUUID(),...c}));const result=await cloudRequest('rpc/freight_create_company',{method:'POST',body:JSON.stringify({p_company:{id:crypto.randomUUID(),...value},p_contacts:initial})});if(!result.company?.id||!Array.isArray(result.contacts))throw Error('保存结果异常，请刷新后检查。');saved=result.company;contacts=[...result.contacts,...contacts];}companies=editingCompany?companies.map(c=>c.id===editingCompany?saved:c):[saved,...companies];render();renderDetail();$('company-editor').close();invalidateFacets();load({force:true}).then(()=>loadStats(true));});
formHandler('contact-form','contact-error',async data=>{if(!selected)throw Error('请先选择公司。');const value=validateContact(data),prior=contacts.find(c=>c.id===editingContact);
 if(value.channel==='邮箱'&&prior?.channel==='邮箱'&&(prior.status==='失效'||mailPermissions.get(prior.id)?.bounce_kind)&&prior.value.trim().toLowerCase()!==value.value.trim().toLowerCase()){
  value.status='待核实';value.email_allowed=false;
 }
 const saved=await save('freight_contacts',editingContact?value:{id:crypto.randomUUID(),company_id:selected,...value,...(value.channel==='邮箱'?{email_allowed:companies.find(c=>c.id===selected)?.role!=='政企'}:{})},editingContact);contacts=editingContact?contacts.map(c=>c.id===editingContact?saved:c):[saved,...contacts];render();renderDetail();$('contact-editor').close();void loadContactMailPermissions(selected,detailGeneration);invalidateFacets();load({force:true}).then(()=>loadStats(true));});
formHandler('followup-form','followup-error',async data=>{const result=String(data.result||'').trim(),next_action=String(data.next_action||'').trim();if(!result)throw Error('请填写沟通结果。');if(data.next_date&&!next_action)throw Error('安排下次联系时，请填写下一步动作。');const saved=await save('freight_followups',{company_id:selected,result,next_action,next_date:data.next_date||null,owner_id:currentUser().id});followups.unshift(saved);render();renderDetail();$('followup-form').reset();invalidateFacets();load({force:true}).then(()=>loadStats(true));});
document.querySelectorAll('[data-close]').forEach(b=>b.addEventListener('click',()=>$(b.dataset.close).close()));
$('logout').addEventListener('click',async()=>{++generation;++detailGeneration;++statsRequest;statsRefreshPending=false;stats=null;statsLoading=false;statsLoadedAt=0;statsRetryAfter=0;invalidateFacets();listController?.abort();loading=false;listReadKey=null;listIds=[];listTotal=0;invalidateList();try{await logout();}catch{}companies=[];contacts=[];shipments=[];followups=[];selected=null;selectedCompanies.clear();for(const id of ['detail','company-editor','contact-editor','mail-permission-editor','crm-mail-bulk-permission','crm-website-preview'])$(id).close();render();authUI();});
$('refresh').addEventListener('click',()=>{invalidateFacets();load({force:true}).then(()=>loadStats(true));});$('add-company').addEventListener('click',()=>openCompany());$('edit-company').addEventListener('click',async()=>{try{const id=selected,rows=await cloudRequest('freight_companies?id=eq.'+encodeURIComponent(id)+'&select=*&limit=1');if(selected!==id)return;if(!rows.length)throw Error('客户不存在或无权访问');companies=mergeRows(companies,rows);openCompany(rows[0]);}catch(e){$('followup-error').textContent=e.message;}});$('add-contact').addEventListener('click',()=>openContact());
$('company-recent').onclick=()=>{companyDateScope='recent';page=1;load();};
$('company-all-dates').onclick=()=>{companyDateScope='all';page=1;load();};
$('company-all-due').onclick=()=>{clearAllFilters();$('due').value='due';page=1;load();};
$('apply-filters').onclick=()=>{page=1;load();};
$('search').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();page=1;load();}});
const locationFilter=installCrmLocationFilter({country:$('region-country-filter'),city:$('region-filter'),list:$('crm-region-options'),catalog:countryCatalog,loadCities:p_country=>cloudRequest('rpc/freight_crm_city_options',{method:'POST',body:JSON.stringify({p_country})})});
onCountryChange(locationFilter.updateCountries);
for(const id of ['search','stage-filter','source-filter','directory-filter','group-filter','status','due','region-country-filter','region-filter','business-region-filter','role-filter','industry-filter','owner-filter','contact-filter','mail-permission-filter','mail-group-filter','mail-sent-filter','enrichment-filter','contact-added-filter','contact-added-date'])$(id).addEventListener(['search','region-filter','industry-filter'].includes(id)?'input':'change',()=>{page=1;markFiltersPending();});
$('contact-added-filter').addEventListener('change',()=>{$('contact-added-date-label').hidden=$('contact-added-filter').value!=='date';if($('contact-added-filter').value==='date'&&!$('contact-added-date').value)$('contact-added-date').value=chinaDate();});
function fillGroups(){
 const select=$('group-filter'),previous=select.value,options=(facets?.groups||[]).map(r=>({...r,isBatch:/^[A-Z][A-Z0-9-]*-\d{8}$/.test(r.name)}));
 select.replaceChildren(new Option('全部客户分组',''),new Option('未分组','__ungrouped'));
 for(const [isBatch,label] of [[true,'采集批次'],[false,'联系分组']]){const rows=options.filter(x=>x.isBatch===isBatch);if(!rows.length)continue;const group=document.createElement('optgroup');group.label=label;for(const row of rows)group.append(new Option(`${row.name}（${row.count}家）`,row.name));select.append(group);}
 select.value=previous;if(select.selectedIndex<0)select.value='';
}
function fillMailGroups(){
 const select=$('mail-group-filter'),previous=select.value;
 const groups=(facets?.mail_groups||[]).filter(row=>row.name!=='__ungrouped').sort((a,b)=>a.name.localeCompare(b.name,'zh-CN'));
 select.replaceChildren(new Option('全部邮件分组',''),new Option('未分组邮箱','__ungrouped'));
 for(const {name,count} of groups)select.append(new Option(name+'（'+count+'家）',name));
 if(previous&&previous!=='__ungrouped'&&!groups.some(row=>row.name===previous))select.append(new Option(previous,previous));
 select.value=previous;
}
function fillOwners(){const value=$('owner-filter').value;$('owner-filter').replaceChildren(new Option('全部',''));for(const owner of (facets?.owners||[]))$('owner-filter').append(new Option(owner,owner));$('owner-filter').value=value;}
function syncCompanySelection(){
 syncListAvailability();
 const count=selectedCompanies.size,chosen=listIds.filter(id=>selectedCompanies.has(id)).length;
 const canBatch=listCurrent&&selectRequest?.generation!==generation&&count>0;
 document.querySelector('.crm-selection').dataset.selected=String(count>0);
 $('company-select-page').checked=listIds.length>0&&chosen===listIds.length;
 $('company-select-page').indeterminate=chosen>0&&chosen<listIds.length;
 $('company-selection').textContent=listCurrent?'筛选匹配 '+listTotal+' 家 · 已选 '+count+' 家':'已选 '+count+' 家';
 for(const id of ['bulk-mail-permission','mail-selected','marketing-selected','bulk-company','bulk-followup','export-selected','complete-selected-contacts','crm-website-preview-selected'])$(id).disabled=!canBatch;
 $('marketing-selected').disabled=!canBatch||governmentView||filters().role==='政企';
 $('bulk-email-verification').disabled=!listCurrent||selectRequest?.generation===generation||!listTotal;
}
$('company-select-page').onchange=e=>{if(!listCurrent)return;for(const c of pageCompanies)e.target.checked?selectedCompanies.add(c.id):selectedCompanies.delete(c.id);render();};$('select-filtered').onclick=selectMatching;$('clear-selection').onclick=()=>{selectRequest=null;selectedCompanies.clear();$('crm-completion-notice').textContent='';render();};function clearAllFilters(){priorityView='';companyDateScope='recent';for(const id of ['search','stage-filter','source-filter','directory-filter','group-filter','status','due','region-country-filter','region-filter','business-region-filter','role-filter','industry-filter','owner-filter','contact-filter','mail-permission-filter','mail-group-filter','mail-sent-filter','enrichment-filter','contact-added-filter','contact-added-date'])$(id).value='';$('contact-added-date-label').hidden=true;if(peerView||governmentView)$('role-filter').value=governmentView?'政企':'同行';locationFilter.clear();page=1;}
$('clear-filters').onclick=()=>{clearAllFilters();load();};
const directDevelopment=installDirectDevelopment({prepareSelection:selectedData,getCompanies:()=>companies,getContacts:()=>contacts,isLowerPriority:lowerPriority,selected:selectedCompanies,refresh:load,render:refreshWorkspace,open:openDetail});
installCrmMailBulkPermission({request:cloudRequest,userId:()=>currentUser()?.id,selected:()=>selectedCompanies,onSaved:refreshAfterMailStatusSaved,currentState:()=>$('mail-permission-filter').value});
installCrmBulk({prepareSelection:selectedData,getCompanies:()=>companies,getContacts:()=>contacts,selected:selectedCompanies,applyCompanies:rows=>{const map=new Map(rows.map(r=>[r.id,r]));companies=companies.map(c=>map.get(c.id)||c);fillOwners();render();},applyFollowups:rows=>{followups.unshift(...rows);render();},render:refreshWorkspace});
installMailVerification({buttonId:'bulk-email-verification',extraButtons:{'verify-company-mail':'detail'},prepare:async mode=>{
 const ids=mode==='detail'?[selected].filter(Boolean):selectedCompanies.size?[...selectedCompanies]:pageCompanies.map(c=>c.id);
 if(!ids.length)throw Error('没有可核实的客户。');
 if(ids.length>300)throw Error('每次最多选择 300 家客户核实，请缩小范围。');
 const uid=currentUser()?.id,stamp=generation,scopeRows=[];
 for(let i=0;i<ids.length;i+=50){
  const filter=encodeURIComponent('('+ids.slice(i,i+50).map(id=>JSON.stringify(id)).join(',')+')');
  const batch=await all('freight_contacts?channel=eq.'+encodeURIComponent('邮箱')+'&mail_dns_result=is.null&company_id=in.'+filter);
  if(uid!==currentUser()?.id||stamp!==generation||mode==='detail'&&selected!==ids[0])throw Error('客户范围已变化，请重试。');
  scopeRows.push(...batch);
 }
 verificationScope={value:'selected',label:mode==='detail'?'当前客户的邮箱':selectedCompanies.size?'已选客户的邮箱':'本页客户的邮箱',rows:scopeRows};
},getContacts:()=>verificationScope?.rows||[],getEpoch:()=>generation+':'+(currentUser()?.id||''),
getScopes:()=>verificationScope?[verificationScope]:[],notice:()=>$('detail').open?$('followup-error'):$('notice'),
applyRows:rows=>{
 const map=new Map(rows.map(r=>[r.id,r]));contacts=contacts.map(c=>map.get(c.id)||c);
 verificationScope.rows=verificationScope.rows.map(c=>map.get(c.id)||c);
},render:()=>{if($('detail').open)renderDetail();}});
$('prev').addEventListener('click',()=>{page--;load();});$('next').addEventListener('click',()=>{page++;load();});render();authUI();if(currentUser())load();



async function quickPatch(company,patch,control){control.disabled=true;try{const rows=await cloudRequest('freight_companies?id=eq.'+encodeURIComponent(company.id)+'&updated_at=eq.'+encodeURIComponent(company.updated_at),{method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify({...patch,updated_at:new Date().toISOString()})});if(rows.length!==1)throw Error('资料已变化，请刷新后重试。');companies=companies.map(c=>c.id===company.id?rows[0]:c);render();renderDetail();$('notice').textContent='已更新 '+company.company_name+' 的分类。';load({force:true}).then(()=>loadStats());}catch(e){$('notice').textContent=e.message;render();}finally{control.disabled=false;}}
function renderQuickViews(){
 const node=$('crm-quick-views');node.replaceChildren();if(keyView)return;
 const added=btn('今日新增联系方式 '+(stats?.contact_added_today??'—'),()=>{$('contact-added-filter').value=$('contact-added-filter').value==='today'?'':'today';$('contact-added-date-label').hidden=true;page=1;load();});
 added.setAttribute('aria-pressed',String($('contact-added-filter').value==='today'));node.append(added);
 const gap=btn('待补全联系方式 '+(stats?.needs??'—'),()=>{$('contact-filter').value=$('contact-filter').value==='needs-contact'?'':'needs-contact';page=1;load();});
 gap.setAttribute('aria-pressed',String($('contact-filter').value==='needs-contact'));node.append(gap);
}


function appendAcquisitionSources(company){for(const ref of company?.source_refs||[]){const box=document.createElement('details'),summary=document.createElement('summary');summary.textContent=typeof ref==='string'?'导入批次 / 来源：'+ref:'获客来源：'+(ref.exhibition||ref.source||'其他')+(ref.edition?' · '+ref.edition:'');box.append(summary,paragraph(typeof ref==='object'?JSON.stringify(ref,null,2):ref));if(ref&&typeof ref==='object')for(const key of ['url','website']){try{const u=new URL(ref[key]);if(!['http:','https:'].includes(u.protocol)||u.username||u.password)continue;const a=document.createElement('a');a.href=u.href;a.textContent=key==='website'?'企业官网':'原始来源';a.target='_blank';a.rel='noopener noreferrer';box.append(a,document.createTextNode(' '));}catch{}}$('sources').append(box);}}

$('mail-selected').onclick=()=>writeMail([...selectedCompanies]);

async function loadMailTimeline(id,dg){
 let section=$('customer-mail-timeline');if(!section){section=document.createElement('section');section.id='customer-mail-timeline';$('detail').append(section);}
 section.replaceChildren();const title=document.createElement('h3');title.textContent='邮件往来';section.append(title,paragraph('正在读取…'));
 try{
  const query='?company_id=eq.'+encodeURIComponent(id)+'&select=*';
  const results=await Promise.allSettled([cloudRequest('freight_mail_messages'+query+'&order=created_at.desc&limit=100'),cloudRequest('freight_mail_inbox'+query+'&order=received_at.desc&limit=100')]);
  if(dg!==detailGeneration||selected!==id)return;section.replaceChildren(title);
  section.append(btn('写邮件',()=>writeMail([id])));
  const states={draft:'草稿',scheduled:'后台排队',sending:'发送中',sent:'服务器已接受',failed:'失败',unknown:'结果待核查'};
  const outgoing=results[0].status==='fulfilled'?results[0].value.map(m=>({date:m.status==='sent'?(m.sent_at||m.created_at):m.created_at,label:'发出 · '+(states[m.status]||m.status)+' · '+m.recipient,subject:m.subject,body:()=>mailContent(m.body||'').text})):[];
  const incoming=results[1].status==='fulfilled'?results[1].value.map(m=>({date:m.received_at,label:'收到 · '+m.from_email,subject:m.subject,body:()=>m.body_text||''})):[];
  for(const [index,result] of results.entries())if(result.status==='rejected')section.append(paragraph((index?'收件':'发件')+'记录暂不可读取：'+result.reason.message));
  const timeline=[...outgoing,...incoming].sort((a,b)=>String(b.date).localeCompare(String(a.date)));
  for(const item of timeline){const details=document.createElement('details'),summary=document.createElement('summary');summary.textContent=new Date(item.date).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'})+' · '+item.label+' · '+item.subject;details.append(summary);details.addEventListener('toggle',()=>{if(details.open&&details.children.length===1){try{details.append(paragraph(item.body()));}catch{details.append(paragraph('正文格式暂不支持，请到邮件记录查看。'));}}});section.append(details);}
  section.append(paragraph(timeline.length?'显示最近100封发件及100封收件。':'暂无可显示的邮件记录。'));
 }catch(error){if(dg===detailGeneration&&selected===id)section.append(paragraph(error.message));}
}



$('portal-account-panel').addEventListener('toggle',()=>{if($('portal-account-panel').open&&selected)void loadPortalAccount(selected);});
async function loadPortalAccount(id){
 const status=$('portal-account-status'),members=$('portal-account-members');if(!status)return;
 status.textContent='正在读取账户信息…';members.replaceChildren();
 try{const data=await cloudRequest('rpc/freight_crm_portal_account',{method:'POST',body:JSON.stringify({p_crm_company_id:id})});
 if(selected!==id)return;status.textContent=data?'客户门户企业：'+data.company_name:'尚未开通客户端账户';
 for(const email of data?.members||[]){const p=document.createElement('p');p.textContent='已授权邮箱：'+email;members.append(p)}
 }catch(e){if(selected===id)status.textContent='账户信息不可用：'+e.message}
}
$('portal-account-form')?.addEventListener('submit',async event=>{
 event.preventDefault();if(!selected)return;const id=selected,email=$('portal-account-email').value.trim();
 if(!confirm('确认将 '+email+' 授权到当前客户企业？该账号可查看该企业的订单及已关联询价。'))return;
 const button=event.currentTarget.querySelector('button');button.disabled=true;
 try{await cloudRequest('rpc/freight_crm_portal_assign',{method:'POST',body:JSON.stringify({p_crm_company_id:id,p_email:email})});$('portal-account-email').value='';await loadPortalAccount(id)}
 catch(e){$('portal-account-status').textContent='授权失败：'+e.message}finally{button.disabled=false}
});

$('portal-account-create').addEventListener('click',async()=>{
 if(!selected)return;const id=selected,email=$('portal-account-email').value.trim();
 if(!/^\S+@\S+\.\S+$/.test(email)){$('portal-account-status').textContent='请先填写有效的客户邮箱';return}
 if(!confirm('为 '+email+' 创建新账号并生成一次性初始密码？请先确认邮箱属于当前客户。'))return;
 const button=$('portal-account-create');button.disabled=true;$('portal-created-password').textContent='';
 try{
 const token=await workspaceToken();
 const response=await fetch('https://hcorkkudgicarsmexnqf.supabase.co/functions/v1/crm-create-client-account',{method:'POST',headers:{'Content-Type':'application/json',apikey:'sb_publishable_nB2eShVqNNkND-zOSHYSnQ_Pf2xtBgp',Authorization:'Bearer '+token},body:JSON.stringify({crm_company_id:id,email,mode:'create'})});
 const data=await response.json();if(!response.ok)throw Error(data.error||'创建失败');
 $('portal-created-password').textContent='初始密码（仅本次显示，请安全交付客户）：'+data.temporary_password;
 await loadPortalAccount(id);
 }catch(e){$('portal-account-status').textContent='创建失败：'+e.message}finally{button.disabled=false}
});

$('portal-account-reset').addEventListener('click',async()=>{
 if(!selected)return;const id=selected,email=$('portal-account-email').value.trim();
 if(!/^\S+@\S+\.\S+$/.test(email)){$('portal-account-status').textContent='请先填写有效的客户邮箱';return}
 if(!confirm('确认重置 '+email+' 的客户门户密码？旧密码将立即失效，并生成一次性新密码。'))return;
 const button=$('portal-account-reset');button.disabled=true;$('portal-created-password').textContent='';
 try{
 const token=await workspaceToken();
 const response=await fetch('https://hcorkkudgicarsmexnqf.supabase.co/functions/v1/crm-create-client-account',{method:'POST',headers:{'Content-Type':'application/json',apikey:'sb_publishable_nB2eShVqNNkND-zOSHYSnQ_Pf2xtBgp',Authorization:'Bearer '+token},body:JSON.stringify({crm_company_id:id,email,mode:'reset'})});
 const data=await response.json();if(!response.ok)throw Error(data.error||'重置失败');
 $('portal-created-password').textContent='新临时密码（仅本次显示，请安全交付客户）：'+data.temporary_password;
 await loadPortalAccount(id);
 }catch(e){$('portal-account-status').textContent='重置失败：'+e.message}finally{button.disabled=false}
});

const countryOptions=document.createElement('datalist');countryOptions.id='crm-country-options';document.body.append(countryOptions);document.querySelector('#company-form [name=region]').setAttribute('list',countryOptions.id);
function refreshCountryOptions(){countryOptions.replaceChildren(...countryCatalog.filter(r=>r.enabled).map(c=>{const option=new Option(c.name_zh,c.name_zh);option.label=c.name_en+' · '+c.business_region;return option;}));}
refreshCountryOptions();
countriesRequest.then(changed=>{if(!changed)return;refreshCountryOptions();if(listCurrent)render();});

installMarketingImport({selected:()=>[...selectedCompanies],request:cloudRequest,user:()=>currentUser()?.id});
