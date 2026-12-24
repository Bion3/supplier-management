import {weekCapacity} from './mail-week.js';
import {supplierReferenceTemplates} from './supplier-mail-templates.js';
import {supplierPurposes,isSupplierPurpose,supplierIdValid,validateSupplierMail,buildSupplierMessage,readSupplierScope,loadSupplierScope,planSupplierRecipients} from './supplier-mail.js';
import {readTaskHeaders} from './mail-task-model.js';
import {loadCountryCatalog} from './country-loader.js';
const countryCatalog=loadCountryCatalog();
import {appendSignature,signaturePreference,signatureLogo,outreachSignature} from './mail-signature.js';
import {templatePool,assignTemplates,templateLanguage,templateEditorPayload,withoutLegacyTemplateSignature} from './mail-templates.js';
import {outreachPlan,handoffContacts,previewAdditions,newCustomerRecipients} from './mail-acquisition-model.js';
import {loadBatchedMailDirectory,loadSelectedMailDirectory,loadNewCustomerDirectory,searchMailCompanies} from './mail-directory.js';
import {companyGroupOptions} from './crm-model.js';
import {installDraftBulk} from './mail-drafts.js';
import {createDraftSavePlan,persistDraftBatches} from './mail-draft-save.js';
import {chinaDayStart,isActiveDelivery,mailQueueTiming,deliveryAuditText} from './mail-queue-display.js';
import {mailHistoryPath} from './mail-history-scope.js';
import {readInlineSelection,loadScopedCompanyMail} from './mail-selected-scope.js';
import {installMailVerification} from './mail-verification.js';
import {createPager} from './pagination.js';
import {mailContent,personaliseBody} from './mail-content.js';
import {createMailEditor} from './mail-editor.js';
import {clearLocalImageCache,hydrateLocalMailImages} from './mail-local-images.js';
import {defaultRules,chinaInput,scheduleISO,validateRules} from './mail-rules.js';
import {login,logout,currentUser,cloudRequest,cloudCount,appRequest,syncAuthShell} from './cloud.js';
import {personalise,validateMail,validEmail,prepareRecipientDirectory,regionInfo,groupNames,selectRows,selectionState,emailContactScope,sentRecipientEmails,mailContactReason} from './mail-model.js';
const $=id=>document.getElementById(id);
const selectedTemplates=new Set();
const mailQuery=new URLSearchParams(location.search);
const supplierKey=mailQuery.get('supplier'),supplierNonce=mailQuery.get('supplier_inline'),supplierInline=supplierNonce!==null;
const supplierMode=supplierKey!==null||supplierInline;
let supplierRows=[],supplierIds=[],supplierAdmission=new Map(),supplierPlan={ready:[],skipped:[]};
const inlineNonce=mailQuery.get('crm_inline'),inlineMode=!supplierMode&&inlineNonce!==null;
let inlineBlocked=new Set(),inlineDirty=false;
if(inlineMode||supplierInline){
 document.documentElement.classList.add('crm-inline-mail');
 window.crmMailDialogState=()=>({busy:previewBusy||editor.busy()||signatureEditor.busy()||templateSaving,dirty:inlineDirty});
}
let draftBulk=null,mailView="recipients";
try{const saved=inlineMode||supplierMode?null:sessionStorage.getItem("mail-active-panel");if(["recipients","compose","drafts","marketing"].includes(saved))mailView=saved;}catch{}
if(!supplierMode&&!inlineMode&&mailQuery.get('view')==='marketing')mailView='marketing';
let companies=[],contacts=[],templates=[],messages=[],mailSafety=[],selected=new Set(),page=1,previewRows=[],savedDrafts=[],configured=false,epoch=0,previewBusy=false;
let progressTimer=null,progressGeneration=0,queueQuota=null;
let previewAdjustment=null,filterTimer=null,draftSavePlan=null;
let recipientLoadState='idle',recipientLoadError='',importingNewCustomers=false,fullMode=false;
let quickMetadata=null;
const pager=createPager('prev','next',(value,newSize)=>{page=value-0;render();},30);
const editor=createMailEditor($('body'),$('editor-toolbar'),message=>{$('editor-error').textContent=message;});
const signatureEditor=createMailEditor($('signature-body'),$('signature-toolbar'),message=>{$('signature-feedback').textContent=message;},{signaturePictures:true,brandLogo:signatureLogo});
$('draft-edit-toolbar').replaceChildren(...[...$('editor-toolbar').children].map(node=>node.cloneNode(true)));
const draftEditor=createMailEditor($('draft-edit-body'),$('draft-edit-toolbar'),message=>{$('draft-edit-feedback').textContent=message;});
$('manage-template-toolbar').replaceChildren(...[...$('editor-toolbar').children].map(node=>node.cloneNode(true)));
const templateEditor=createMailEditor($('manage-template-body'),$('manage-template-toolbar'),message=>{$('template-feedback').textContent=message;});
let loadedSignatureKey=null,editingDraft=null,savingDraftEdit=false,templateSaving=false;
let paintedSignature=null;
let rules={...defaultRules};
let loadController,earlyCompose=false;
let cachedDirectory;
function directory(){
 if(cachedDirectory?.contacts===contacts&&cachedDirectory.companies===companies)return cachedDirectory.index;
 const index=prepareRecipientDirectory(contacts,companies);
 cachedDirectory={contacts,companies,index,byContact:new Map(contacts.map(c=>[c.id,c]))};
 return index;
}
const names=()=>directory().companyMap;
const directoryProgress={companies:0,contacts:0};
const historyColumns='supplier_id,draft_batch_id,attempt_id,send_stage,sender_address,id,company_id,contact_id,recipient,purpose,subject,status,message_id,error,reply_status,owner_id,created_at,send_started_at,sent_at,scheduled_at,delivery_status';
function reportDirectoryProgress(kind,count){
 if(recipientLoadState!=='loading')return;
 directoryProgress[kind]=count;
 const note='正在加载客户邮箱… 已读取 '+directoryProgress.contacts+' 条邮箱 / '+directoryProgress.companies+' 家公司';
 $('recipient-state').textContent=note;
}
async function loadMailSafety(signal){
 return all('freight_mail_messages?status=in.(sent,scheduled,sending,unknown)','created_at.desc,id.desc',signal,'id,recipient,purpose,status,created_at,sent_at');
}
function mailAuditRows(){
 const merged=new Map(mailSafety.map(m=>[m.id,m]));
 for(const m of messages)merged.set(m.id,m);
 return [...merged.values()];
}
let historyController,lastHistoryScope='',historyReady=false;
async function refreshVisibleHistory(){
 const scope=$('history-scope').value,user=currentUser()?.id;
 if(!user)return;
 historyController?.abort();const controller=new AbortController();historyController=controller;
 const active=()=>currentUser()?.id===user&&historyController===controller;
 const hadHistory=!!lastHistoryScope,previous=messages;
 historyReady=false;
 $('history-retry').hidden=true;
 $('history-scope-state').textContent='正在读取发送记录…';
 draftBulk?.render();
 try{
  const quotaRequest=readQueueQuota().catch(()=>null);
  const next=await readTaskHeaders(mailHistoryPath(scope),historyColumns,cloudRequest,{signal:controller.signal,onFirst:rows=>{
   if(active()&&!hadHistory){messages=rows;draftBulk?.render();}
  }});
  if(!active())return;
  messages=next;lastHistoryScope=scope;historyReady=true;
  const today=next.filter(m=>m.send_started_at&&Date.parse(m.send_started_at)>=Date.parse(chinaDayStart()));
  const total=status=>today.filter(m=>m.status===status).length;
  $('history-scope-state').textContent='今日记录：服务器已接收 '+total('sent')+' 封 · 待核实 '+total('unknown')+' 封';
  void quotaRequest.then(quota=>{if(quota&&historyReady&&messages===next&&currentUser()?.id===user)$('history-scope-state').textContent+=' · 剩余额度 '+Math.max(0,quota.cap-quota.used)+' / '+quota.cap+' · '+deliveryAuditText(quota.health);});
 }catch(error){
  if(!active()||error.name==='AbortError')return;
  historyReady=hadHistory;
  if(hadHistory)messages=previous;
  if(lastHistoryScope)$('history-scope').value=lastHistoryScope;
  $('history-scope-state').textContent='发送记录读取失败'+(hadHistory?'，仍显示上次结果':'')+'：'+error.message;
  $('history-retry').hidden=false;
 }finally{if(active()){historyController=null;draftBulk?.resetPage();render();}}
}
async function loadDraftInputs(rows){
 const ids=[...new Set(rows.map(row=>row.company_id).filter(Boolean))],bodies=new Map(),companies=[],contacts=[],blocked=new Set();
 for(let i=0;i<ids.length;i+=1000){
  const scope=await loadScopedCompanyMail(ids.slice(i,i+1000),cloudRequest);
  companies.push(...scope.companies);contacts.push(...scope.contacts);
  for(const email of scope.blocked)blocked.add(email);
 }
 for(let i=0;i<rows.length;i+=50){
  const part=rows.slice(i,i+50).map(row=>row.id);
  const rich=await cloudRequest('freight_mail_messages?status=eq.draft&id=in.'+encodeURIComponent('('+part.join(',')+')')+'&select=id,body');
  for(const row of rich)bodies.set(row.id,row.body);
 }
 await loadQuickMetadata();
 for(const email of blocked)contacts.push({id:'blocked:'+email,channel:'邮箱',value:email,email_allowed:false});
 return {rows:rows.map(row=>({...row,body:bodies.get(row.id)})),contacts,companies};
}

const mailColumns={
 freight_companies:'id,company_name,status,role,region,addresses,current_routes,historical_routes,source_refs,development_stage,is_key_customer',
 freight_contacts:'id,company_id,name,channel,value,status,email_allowed,mail_groups',
};
async function all(table,order='id.asc',signal,select){
 if(table==='freight_contacts'||table==='freight_companies'){
  const kind=table==='freight_contacts'?'contacts':'companies';
  try{return await loadBatchedMailDirectory(kind,cloudRequest,{signal,onProgress:count=>{if(!signal?.aborted)reportDirectoryProgress(kind,count);}});}
  catch(error){throw Error(`${table==='freight_contacts'?'客户邮箱':'公司资料'}读取失败（${error.message}）`);}
 }
 const rows=[],size=1000,columns=select||mailColumns[table]||'*';
 for(let offset=0;;offset+=size){
  let batch;
  try{batch=await cloudRequest(`${table}${table.includes('?')?'&':'?'}select=${columns}&order=${order}&limit=${size}&offset=${offset}`,{signal});}
  catch(error){throw Error(`${{freight_companies:'公司资料',freight_contacts:'客户邮箱',freight_mail_templates:'邮件模板',freight_mail_messages:'发送记录'}[table]||table}读取失败（第 ${Math.floor(offset/size)+1} 页）：${error.message}`);}
  rows.push(...batch);if(batch.length<size)return rows;
 }
}
// Scoped lookup shares the normal recipient selection and send checks. It
// deliberately does not navigate to the recipient tab or write any mail data.
const composeSearch={timer:null,controller:null,scope:null};
function resetComposeSearch(clear=false){
 clearTimeout(composeSearch.timer);
 composeSearch.controller?.abort();composeSearch.controller=null;composeSearch.scope=null;
 $('compose-customer-results').replaceChildren();$('compose-customer-results').hidden=true;
 composeSearchStatus('');
 if(clear)$('compose-customer-name').value='';
}
function composeSearchStatus(message){
 const el=$('compose-customer-status');el.textContent=message;el.hidden=!message;
}
function composeSearchResult(...nodes){
 const el=$('compose-customer-results');el.replaceChildren(...nodes);el.hidden=!nodes.length;
}
function lineButton(label,fn){
 const b=document.createElement('button');b.type='button';b.className='secondary';b.textContent=label;b.addEventListener('click',fn);return b;
}
function browseComposeCustomer(){
 resetComposeSearch();
 const input=$('compose-customer-name'),user=currentUser()?.id,query=input.value.trim();
 if(!user||mailView!=='compose'||inlineMode)return;
 if([...query].length<2){composeSearchStatus(query?'至少输入 2 个字符。':'');return;}
 const controller=new AbortController();composeSearch.controller=controller;
 const active=()=>composeSearch.controller===controller&&!controller.signal.aborted&&currentUser()?.id===user&&mailView==='compose';
 composeSearchStatus('正在搜索客户…');
 void searchMailCompanies(query,cloudRequest,{signal:controller.signal}).then(rows=>{
  if(!active())return;
  composeSearchStatus(rows.length>15?'匹配较多，显示前 15 家；可输入更完整的名称。':rows.length?'请选择客户。':'没有匹配的客户。');
  composeSearchResult(...rows.slice(0,15).map(c=>lineButton(c.company_name+(c.region?' · '+c.region:''),()=>loadComposeCustomer(c))));
 }).catch(error=>{if(active())composeSearchStatus('搜索失败：'+error.message);});
}
async function loadComposeCustomer(company){
 resetComposeSearch();
 const user=currentUser()?.id,controller=new AbortController();composeSearch.controller=controller;
 const active=()=>composeSearch.controller===controller&&!controller.signal.aborted&&currentUser()?.id===user&&mailView==='compose';
 composeSearchStatus('正在核对 '+company.company_name+' 的邮箱和发送状态…');
 try{
  const data=await loadScopedCompanyMail([company.id],cloudRequest,{signal:controller.signal});
  if(!active())return;
  if(!data.companies.length){composeSearchStatus('该客户已无法读取，请重新搜索。');return;}
  composeSearch.scope=data;
  renderComposeCustomer(currentPlan());
 }catch(error){if(active())composeSearchStatus('邮箱核对失败：'+error.message);}
}
function composeCandidateContext(scope,plan){
 const email=c=>c.value.trim().toLowerCase();
 const candidates=new Set(scope.contacts.map(email)),index=directory();
 return {rows:plan.rows,contacts:[...plan.rows,...scope.contacts],
  messages:[...mailAuditRows().filter(m=>candidates.has(m.recipient?.trim().toLowerCase())),...scope.messages],
  options:{onePerCompany:$('one-per-company').checked,recentDays:Number($('recent-days').value),
   companyRows:[...plan.rows.map(c=>index.companyMap.get(c.company_id)).filter(Boolean),...scope.companies],
   blockedEmails:[...scope.blocked,...[...candidates].filter(e=>index.blocked.has(e)||inlineBlocked.has(e))]}};
}
function composeCandidateReason(contact,{rows,contacts,messages,options}){
 if(selected.has(contact.id))return '';
 if(recipientLoadState!=='ready')return '等待收件人核对完成';
 return outreachPlan([...rows,contact],contacts,messages,options).skipped.find(r=>r.contact.id===contact.id)?.reason||'';
}
function mergeById(before,after){return [...new Map([...before,...after].map(row=>[row.id,row])).values()];}
function selectComposeEmail(contact,scope){
 if(scope!==composeSearch.scope||!currentUser()||mailView!=='compose')return;
 if(selected.has(contact.id)){selected.delete(contact.id);render();return;}
 if(composeCandidateReason(contact,composeCandidateContext(scope,currentPlan())))return;
 // Scope data comes from the existing authorization and suppression RPC.
 companies=mergeById(companies,scope.companies);
 contacts=mergeById(contacts,scope.contacts);
 mailSafety=mergeById(mailSafety,scope.messages);
 for(const email of scope.blocked)inlineBlocked.add(email);
 selected.add(contact.id);render();
}
function renderComposeCustomer(plan){
 $('compose-customer').hidden=inlineMode||supplierMode;
 if(inlineMode||supplierMode||mailView!=='compose')return;
 const list=$('compose-current-recipients'),ids=[...selected];
 list.replaceChildren();list.hidden=!ids.length;
 const companyNames=names();
 for(const id of ids.slice(0,10)){
  const contact=cachedDirectory.byContact.get(id);if(!contact)continue;
  const item=document.createElement('li'),label=document.createElement('span');
  label.textContent=contact.value;label.title=companyNames.get(contact.company_id)?.company_name||'';
  const remove=lineButton('×',()=>{selected.delete(id);render();});
  remove.setAttribute('aria-label','移除 '+contact.value);item.append(label,remove);list.append(item);
 }
 if(ids.length>10){const more=document.createElement('li');more.textContent='另有 '+(ids.length-10)+' 个';list.append(more);}
 const scope=composeSearch.scope;if(!scope)return;
 const [company]=scope.companies,context=composeCandidateContext(scope,plan);
 composeSearchStatus(company.company_name+(scope.contacts.length?' · 选择要加入的邮箱':' · 档案暂无邮箱'));
 composeSearchResult(...scope.contacts.map(c=>{
  const row=document.createElement('div'),label=document.createElement('span'),state=document.createElement('div');
  row.className='compose-email-choice';label.textContent=(c.name?c.name+' · ':'')+c.value;
  const chosen=selected.has(c.id),reason=chosen?plan.skipped.find(r=>r.contact.id===c.id)?.reason:composeCandidateReason(c,context);
  const action=lineButton(chosen?'移除':'添加',()=>selectComposeEmail(c,scope));
  action.setAttribute('aria-label',(chosen?'移除 ':'添加 ')+c.value);action.disabled=!chosen&&!!reason;
  state.className='compose-email-reason';state.textContent=reason||'';state.hidden=!reason;
  row.append(label,action,state);return row;
 }));
}
$('compose-customer-name').addEventListener('input',()=>{resetComposeSearch();composeSearch.timer=setTimeout(browseComposeCustomer,280);});
$('compose-customer-name').addEventListener('keydown',event=>{if(event.key==='Enter'&&!event.isComposing){event.preventDefault();browseComposeCustomer();}else if(event.key==='Escape')resetComposeSearch();});
$('compose-customer-submit').addEventListener('click',browseComposeCustomer);
function authUI(){syncAuthShell();}
function readHandoff(){
 if(new URLSearchParams(location.search).get('from')!=='acquisition')return null;
 try{return JSON.parse(sessionStorage.getItem('mail-acquisition-selection')||'null');}catch{return null;}
}
function setPreviewReady(ready){
 $('compose-preview').disabled=!ready||(supplierMode?!supplierPlan.ready.length:!currentPlan().rows.length);
}
function showSelectedWhileLoading(batch,{companies:earlyCompanies,contacts:earlyContacts}){
 const byId=new Map(earlyCompanies.map(c=>[c.id,c])),emailCounts=new Map(),examples=new Map();
 for(const c of earlyContacts){emailCounts.set(c.company_id,(emailCounts.get(c.company_id)||0)+1);if(!examples.has(c.company_id))examples.set(c.company_id,c.value);}
 const summary=$('handoff-fast-summary'),list=$('handoff-fast-list');
 list.replaceChildren();
 const visible=batch.companyIds.filter(id=>byId.has(id));
 for(const id of visible.slice(0,30)){
  const li=document.createElement('li'),count=emailCounts.get(id)||0;
  li.textContent=byId.get(id).company_name+'：'+(count?(examples.get(id)||'')+(count>1?' 等 '+count+' 个邮箱':''):'暂无邮箱');
  list.append(li);
 }
 summary.textContent='已先载入 '+visible.length+' 家客户、'+earlyContacts.length+' 条邮箱'+(batch.companyIds.length>30?'（仅显示前 30 个所选客户中的已载入项）':'')+'。正在核对发信记录和联系状态，完成后可预览与发送。';
 $('handoff-fast').hidden=false;
}
async function load(){
 if(supplierMode)return loadSupplierMail();
 if(inlineMode)return loadInlineMail();
 const keepComposer=!fullMode&&(templates.length>0||!!$('subject').value||!!editor.get());
 if(!fullMode&&$('view-mode').value==='selected'&&!selected.size)clearRecipientFilters();
 fullMode=true;quickMetadata=null;
 clearTimeout(filterTimer);filterTimer=null;
 loadController?.abort();loadController=new AbortController();const {signal}=loadController,e=++epoch;
 const batch=readHandoff(),handoffValid=handoffContacts(batch,currentUser()?.id,[])!==null;
 if(handoffValid&&!earlyCompose){mailView='recipients';applyMailView();}
 $('handoff-fast').hidden=true;$('handoff-fast-compose').hidden=true;setPreviewReady(false);$('prepare-send').disabled=true;
 recipientLoadState='loading';recipientLoadError='';directoryProgress.contacts=directoryProgress.companies=0;
 $('recipient-count').textContent='正在加载客户邮箱…';renderRecipientState();
 const stillLoading=()=>e===epoch&&recipientLoadState==='loading'&&batch?.userId===currentUser()?.id;
 const templatesRequest=all('freight_mail_templates','id.asc',signal);
 if(handoffValid){
  const selectedRequest=loadSelectedMailDirectory(batch.companyIds.slice(0,30),cloudRequest,{signal});
  selectedRequest.then(result=>{if(stillLoading())showSelectedWhileLoading(batch,result);}).catch(()=>{});
  Promise.all([selectedRequest,templatesRequest]).then(([result,availableTemplates])=>{
   if(!stillLoading()||!result.contacts.length||earlyCompose)return;
   const button=$('handoff-fast-compose');
   button.hidden=false;
   button.onclick=()=>{
    if(!stillLoading())return;
    earlyCompose=true;templates=availableTemplates;$('purpose').value='开发客户';loadSignature();renderTemplates();
    $('composer-summary').textContent='已载入 '+result.contacts.length+' 条样本邮箱 · 正在核对全部所选客户，完成后可预览';
    mailView='compose';applyMailView();
   };
  }).catch(()=>{}); // The normal full-load path remains the fallback.
 }
 try{
  const [nextContacts,nextCompanies,nextTemplates,nextSafety,settings]=await Promise.all([
   all('freight_contacts','id.asc',signal),all('freight_companies','id.asc',signal),
   templatesRequest,loadMailSafety(signal),
   appRequest('/api/mail',{signal}),
  ]);
  await countryCatalog;
  if(e!==epoch)return;
  contacts=nextContacts;companies=nextCompanies;templates=nextTemplates;mailSafety=nextSafety;
  updateSettings(settings);
  const contactIds=new Set(contacts.map(c=>c.id));selected=new Set([...selected].filter(id=>contactIds.has(id)));applyHandoff();
  $('handoff-fast').hidden=true;
  recipientLoadState='ready';setPreviewReady(true);if(!earlyCompose&&!keepComposer){loadSignature();renderTemplates();}earlyCompose=false;renderFilterOptions();render();$('notice').textContent='邮件数据已同步。';if(mailView==='drafts'&&!historyController&&!historyReady)void refreshVisibleHistory();
 }catch(err){if(e===epoch){
  loadController.abort();recipientLoadState='error';recipientLoadError=err.message;$('recipient-count').textContent='读取失败';
  if(!$('handoff-fast').hidden)$('handoff-fast-summary').textContent='已选客户已载入，但发信状态尚未核对，请重试读取。';
  renderRecipientState();$('notice').textContent=err.message;authUI();
 }}
}
function updateSettings(settings){
 configured=settings.configured;rules=settings.rules||{...defaultRules};fillRuleSettings();
 $('connection').textContent=configured?'专用密码已配置，可发送测试邮件验证连接。':'尚未配置 SMTP_PASSWORD；模板、预览和草稿可使用，发送暂不可用。';
 $('test-mail').disabled=!configured;
}
async function checkSupplierRecipient(id,email){
 return cloudRequest('rpc/freight_supplier_mail_reason',{method:'POST',body:JSON.stringify({p_supplier:id,p_email:email})});
}
function showSupplierPlan(plan){
 const description=$('compose-supplier'),label=$('supplier-selection-summary'),list=$('supplier-selection-rows');
 description.textContent='';
 const summary=document.createElement('strong');
 summary.textContent='已选 '+supplierIds.length+' 家 · 可发送 '+plan.ready.length+' 封 · 跳过 '+plan.skipped.length+' 家';
 description.append(summary);
 label.textContent='查看收件人'+(plan.skipped.length?'及跳过原因':'');
 const entries=[...plan.ready.map(row=>row.company_name+' · '+row.email),...plan.skipped.map(row=>row.name+' · '+row.reason)];
 list.replaceChildren(...entries.map(text=>{const node=document.createElement('li');node.textContent=text;return node;}));
 $('supplier-selection-details').hidden=!entries.length;
}
async function loadSupplierMail(){
 const e=++epoch,userId=currentUser()?.id;
 if(!userId)return;
 recipientLoadState='loading';supplierRows=[];supplierIds=[];supplierPlan={ready:[],skipped:[]};
 $('compose-supplier').textContent='正在核对供应商邮箱…';$('supplier-selection-details').hidden=true;
 setPreviewReady(false);
 try{
  supplierIds=supplierInline?readSupplierScope(supplierNonce,sessionStorage,userId):(supplierIdValid(supplierKey)?[supplierKey]:null);
  if(!supplierIds)throw Error('选中的供应商已过期，请返回供应商档案重新选择。');
  const [rows]=await Promise.all([loadSupplierScope(supplierIds,cloudRequest),loadQuickMetadata()]);
  if(e!==epoch||userId!==currentUser()?.id)return;
  supplierRows=rows;supplierPlan=planSupplierRecipients(supplierIds,rows);
  supplierAdmission=new Map(supplierPlan.ready.map(row=>[row.id,row.email.trim().toLowerCase()]));
  $('template-language').value=supplierPlan.ready.length&&supplierPlan.ready.every(row=>/^(中国|China|CN|中华人民共和国)$/i.test(row.country?.trim()||''))?'zh':'en';
  $('signature-language').value=$('template-language').value;loadSignature();renderTemplates();
  showSupplierPlan(supplierPlan);recipientLoadState='ready';setPreviewReady(true);
 }catch(error){if(e===epoch){recipientLoadState='error';$('compose-supplier').textContent=error.message;setPreviewReady(false);}}
}
async function checkOutreachHold(release=null){
 const session=epoch;
 const banner=$('outreach-warning'),button=$('release-outreach'),message=$('outreach-warning-text');
 button.disabled=true;
 try{
  const hold=await cloudRequest('rpc/freight_outreach_hold',{method:'POST',body:JSON.stringify({p_release:release})});
  if(session!==epoch)return;
  banner.hidden=!hold.id;
  if(!hold.id)return;
  message.textContent='开发信已暂停 · '+hold.reason;
  button.hidden=false;
  button.onclick=()=>{
   if(confirm('已核实发信 IP、退信和邮箱同步状态，确认解除全团队开发信保护？待发草稿仍需手动安排。'))void checkOutreachHold(hold.id);
  };
 }catch(error){
  if(session!==epoch)return;
  banner.hidden=false;
  button.hidden=!release;
  message.textContent='无法确认开发信保护状态 · '+error.message;
 }finally{button.disabled=false;}
}
function startMail(){
 if(!supplierMode&&!inlineMode)void checkOutreachHold();
 if(supplierMode)return loadSupplierMail();
 if(inlineMode)return loadInlineMail();
 if(mailView==='drafts'){fullMode=false;recipientLoadState='ready';clearRecipientFilters('selected');render();void refreshVisibleHistory();return;}
 if(readHandoff())return load();
 fullMode=false;recipientLoadState='ready';setPreviewReady(true);clearRecipientFilters('selected');render();
 if(mailView==='compose'||mailView==='marketing')setMailView(mailView);
}
function loadQuickMetadata(){
 if(quickMetadata)return quickMetadata;
 const e=epoch;
 const pending=Promise.all([all('freight_mail_templates','id.asc'),appRequest('/api/mail'),countryCatalog]).then(([nextTemplates,settings])=>{
  if(e!==epoch)return;
  templates=nextTemplates;updateSettings(settings);loadSignature();renderTemplates();
 }).catch(error=>{if(quickMetadata===pending)quickMetadata=null;throw error;});
 quickMetadata=pending;
 return pending;
}
async function loadInlineMail(){
 const ids=readInlineSelection(inlineNonce,sessionStorage,currentUser()?.id);
 recipientLoadState=ids?'loading':'error';
 recipientLoadError=ids?'':'选中的客户已过期或账号已切换，请关闭窗口后重新选择。';
 $('crm-mail-scope-banner').hidden=false;
 $('crm-mail-scope-summary').textContent=ids?'正在核对 '+ids.length+' 家客户的邮箱和发信状态…':'';
 setPreviewReady(false);
 render();
 if(!ids)return;
 loadController?.abort();const controller=new AbortController();loadController=controller;
 const signal=controller.signal;
 try{
  const [data]=await Promise.all([loadScopedCompanyMail(ids,cloudRequest,{signal}),loadQuickMetadata()]);
  if(signal.aborted||loadController!==controller)return;
  companies=data.companies;contacts=data.contacts;inlineBlocked=data.blocked;mailSafety=data.messages;
  const available=new Set(inlinePlan(contacts).rows.map(row=>row.id));
  selected=new Set([...selected].filter(id=>available.has(id)));
  $('view-mode').value='all';page=1;recipientLoadState='ready';setPreviewReady(true);
  const hasEmail=new Set(contacts.map(c=>c.company_id));
  $('crm-mail-scope-summary').textContent='已核对 '+companies.length+' 家 · '+contacts.length+' 条邮箱 · '+(companies.length-hasEmail.size)+' 家没有邮箱'+(ids.length>companies.length?' · '+(ids.length-companies.length)+' 家不可读取':'');
  render();
 }catch(error){
  if(signal.aborted||loadController!==controller)return;
  recipientLoadState='error';recipientLoadError=error.message;setPreviewReady(false);
  $('crm-mail-scope-summary').textContent='未完成核对，不能选择或预览发送。';render();
 }
}
const deliveryOptions=()=>({recentDays:Number($('recent-days').value),companyRows:companies,blockedEmails:inlineBlocked});
const inlinePlan=rows=>outreachPlan(rows,contacts,mailAuditRows(),deliveryOptions());
function renderRecipientState(count){
 $('all-recipient-filters').hidden=!fullMode;$('browse-directory').hidden=fullMode||inlineMode;
 $('reset-filters').hidden=!fullMode;$('recipient-bulk-management').hidden=!fullMode;
 $('verify-selected').hidden=!fullMode;$('select-filtered').hidden=!fullMode&&!inlineMode;
 const loading=recipientLoadState==='loading',error=recipientLoadState==='error';$('recipient-feedback').hidden=!(loading||error||recipientLoadState==='ready'&&count===0);$('recipient-state').hidden=$('recipient-feedback').hidden;$('recipient-table').hidden=loading||error||count===0;$('recipient-pager').hidden=loading||error||count===0;$('recipient-state').textContent=loading?'正在加载客户邮箱…':error?`客户邮箱读取失败：${recipientLoadError}。请点击重试。`:filters().selectedOnly?(fullMode?'当前没有已选邮箱。':'选择日期带入新增客户，或点击「筛选全部客户」。'):(inlineMode?'所选客户没有匹配的邮箱，可返回客户资源补全。':'没有符合条件的邮箱，请调整筛选或清空筛选条件。');$('retry-recipients').hidden=!error;$('import-new-customers').disabled=!currentUser()||recipientLoadState!=='ready'||importingNewCustomers;$('select-filtered').disabled=recipientLoadState!=='ready'||!count;$('select-all-page').disabled=recipientLoadState!=='ready';}
function cell(text){const td=document.createElement('td');td.textContent=text;return td;}
function button(text,fn){const b=document.createElement('button');b.type='button';b.className='secondary';b.textContent=text;b.addEventListener('click',async()=>{b.disabled=true;try{await fn();}catch(e){$('notice').textContent=e.message;}finally{b.disabled=false;}});return b;}
function renderTemplates(){
 const select=$('template'),selectedId=select.value;
 const blank=document.createElement('option');blank.value='';blank.textContent='不套用模板';
 select.replaceChildren(blank);
 const pool=templatePool(templates,$('purpose').value,$('template-language').value);
 for(const t of pool){const option=document.createElement('option');option.value=t.id;option.textContent=t.name;select.append(option);}
 select.value=pool.some(t=>t.id===selectedId)?selectedId:'';

 renderTemplatePool();
}
function useTemplate(){
 const t=templatePool(templates,$('purpose').value,$('template-language').value).find(t=>t.id===$('template').value);

 if(!t)return;
 $('subject').value=t.subject;editor.set(t.body);
}
function filters(){const scope=$('view-mode').value;return {stage:$('stage').value,source:$('source').value,query:$(inlineMode?'crm-mail-search':'search').value,role:$('role').value,region:$('region').value,verification:({pending:'待核实',valid:'有效',invalid:'失效'})[scope]||'',allowed:scope==='blocked'?'no':'',group:$('group').value,sendStatus:['sent','unsent'].includes(scope)?scope:'',sentEmails:sentRecipientEmails(mailAuditRows()),sendable:['sendable','unsent'].includes(scope),stopped:scope==='stopped',selectedOnly:scope==='selected',selected};}
function filtered(currentFilters=filters()){return directory().filter(currentFilters);}
function renderFilterOptions(){
 const regionOptions=$('region-options');regionOptions.replaceChildren();
 for(const name of [...new Set(companies.map(c=>regionInfo(c).value))].sort((a,b)=>a.localeCompare(b,'zh-CN'))){const option=document.createElement('option');option.value=name;regionOptions.append(option);}
 for(const [id,values,label] of [['role',[...companies.map(c=>c.role||'待核实'),'直客','指定货发货人','同行','海外代理','客户兼供应商','其他'],'全部类型'],['group',companyGroupOptions(companies,contacts).map(g=>g.name),'全部分组']]){
  const select=$(id),previous=select.value;select.replaceChildren();const all=document.createElement('option');all.value='';all.textContent=label;select.append(all);
  if(id==='group'){const empty=document.createElement('option');empty.value='__ungrouped';empty.textContent='未分组';select.append(empty);}
  for(const name of [...new Set(values)].sort((a,b)=>a.localeCompare(b,'zh-CN'))){const o=document.createElement('option');o.value=name;o.textContent=name;select.append(o);}select.value=previous;if(select.selectedIndex<0)select.value='';
 }
}
function applyMailView(){
 $('marketing').hidden=mailView!=='marketing';
 if(mailView==='marketing')$('marketing-count').textContent='已选 '+selected.size+' 个邮箱。';
 $('recipient-panel').hidden=mailView!=='recipients';$('compose-panel').hidden=mailView!=='compose';$('draft-panel').hidden=mailView!=='drafts';$('recipient-actions').hidden=mailView!=='recipients';
 $('prepare-send').hidden=mailView!=='recipients';
 for(const button of document.querySelectorAll('[data-mail-view]')){button.setAttribute('aria-pressed',String(button.dataset.mailView===mailView));}
 $('compose-supplier').hidden=!supplierMode;if(!supplierMode)$('supplier-selection-details').hidden=true;
 if(mailView==='compose'&&currentUser()){loadSignature();renderComposeSignature();}
}
function setMailView(view){
 if(!['recipients','compose','drafts','marketing'].includes(view)||view==='marketing'&&(supplierMode||inlineMode)||inlineMode&&view==='drafts'||supplierMode&&view==='recipients')return;
 if(mailView==='compose'&&view!=='compose')resetComposeSearch();
 mailView=view;try{if(!inlineMode&&!supplierMode)sessionStorage.setItem('mail-active-panel',view);}catch{}applyMailView();
 if(view==='marketing')$('marketing').dispatchEvent(new Event('activate'));
 if(view==='drafts'&&!historyController)void refreshVisibleHistory();
 if(view==='compose'&&!inlineMode&&currentUser()){
  renderComposeCustomer(currentPlan());
  if(!fullMode)void loadQuickMetadata().catch(error=>{$('notice').textContent=error.message;});
 }
}
for(const button of document.querySelectorAll('[data-mail-view]'))button.addEventListener('click',()=>setMailView(button.dataset.mailView));
let lastRecipientRender=null;
function render(){
 const index=directory(),company=index.companyMap,current=filters(),{sentEmails}=current;
 const {selected:selection,sentEmails:ignored,...values}=current;
 const signature=JSON.stringify(values);
 // Eligibility/selection changes remain live; cached scope is reused for pagination
 // and checkboxes when the current view does not depend on selection.
 const unchanged=lastRecipientRender?.index===index&&lastRecipientRender.signature===signature
  &&!current.selectedOnly&&(!current.sendStatus||lastRecipientRender.sentKey===[...sentEmails].join('\0'));
 const rows=unchanged?lastRecipientRender.rows:filtered(current);
 lastRecipientRender={index,signature,sentKey:current.sendStatus?[...sentEmails].join('\0'):'',rows};
 renderRecipientState(rows.length);
 const pages=Math.max(1,Math.ceil(rows.length/pager.size));page=Math.min(Math.max(1,page),pages);$('recipient-count').textContent=`筛选 ${rows.length} 条 / 已选 ${selected.size}`;$('page').textContent=`${page} / ${pages}`;$('prev').disabled=page===1;$('next').disabled=page===pages;
 const plan=currentPlan(),ready=plan.rows.length;
 const rejected=inlineMode?new Map(inlinePlan(contacts).skipped.map(x=>[x.contact.id,x.reason])):null;
 $('composer-summary').textContent=supplierMode?'供应商邮件 · 每家单独发一封':selected.size?`已选 ${selected.size} 条 · 可发送 ${ready} 个不同邮箱`:'可以先写信；选好收件人后再预览发送。';
 $('selection-summary').textContent=`已选 ${selected.size} 条 · 可发送 ${ready} 个不同邮箱 · 跳过 ${plan.skipped.length} 条`;
 $('prepare-send').disabled=ready===0||recipientLoadState!=='ready';
 setPreviewReady(recipientLoadState==='ready');
 $('clear-selection').disabled=selected.size===0;
 pager.update(rows.length,page);
 const pageRows=rows.slice((page-1)*pager.size,page*pager.size),
  canPick=c=>!recipientChoiceReason(c,index,rejected);
 const checkState=selectionState(selected,pageRows.filter(canPick));Object.assign($('select-all-page'),checkState);
 $('select-filtered').disabled=recipientLoadState!=='ready'||!rows.some(canPick);
 if(recipientLoadState!=='ready')$('select-all-page').disabled=true;
 $('recipients').replaceChildren();for(const c of pageRows){
  const co=company.get(c.company_id),tr=document.createElement('tr'),choose=cell(''),checkbox=document.createElement('input');checkbox.type='checkbox';checkbox.checked=selected.has(c.id);checkbox.disabled=!checkbox.checked&&!canPick(c);checkbox.setAttribute('aria-label','选择 '+c.value);checkbox.addEventListener('change',()=>{if(filterTimer){checkbox.checked=selected.has(c.id);return;}if(checkbox.checked)selected.add(c.id);else selected.delete(c.id);render();});choose.append(checkbox);if(selected.has(c.id))tr.className='recipient-selected';
  const mailState=cell(''),details=document.createElement('details'),stateLabel=document.createElement('summary');
  const address=c.value.trim().toLowerCase(),reason=mailContactReason(c,index.blocked,index.companyFacts.get(c.company_id)?.excluded)|| (inlineBlocked.has(address)?'停发、退信或未允许联系':'');
  details.className='mail-contact-disclosure';stateLabel.className=reason?'mail-state-stop':'mail-state-ok';
  stateLabel.textContent=reason?'停止联系':'可联系';details.append(stateLabel);
  if(reason){const note=document.createElement('small');note.textContent=reason;details.append(note);}
  if(fullMode){
   const link=document.createElement('a');link.textContent='到客户档案处理';link.href='/workspace.html?page='+encodeURIComponent('/crm.html?company='+encodeURIComponent(c.company_id));link.target='_top';
   details.append(link);
  }
  mailState.append(details);
  const region=index.companyFacts.get(c.company_id)?.region||regionInfo(co),location=cell(region.value);if(region.inferred){const note=document.createElement('small');note.className='region-inferred';note.textContent='地区按地址推断';location.append(note);}
  const email=cell(c.value),sendState=cell(''),badge=document.createElement('span');badge.className=sentEmails.has(c.value.trim().toLowerCase())?'mail-sent-badge':'mail-unsent-badge';badge.textContent=sentEmails.has(c.value.trim().toLowerCase())?'已发送':'无发送记录';sendState.append(badge);if(inlineMode&&rejected?.has(c.id)){const reason=document.createElement('small');reason.className='crm-mail-ineligible';reason.textContent=rejected.get(c.id);sendState.append(reason);}
  const groups=cell('');for(const group of c.mail_groups||[]){const groupBadge=document.createElement('span');groupBadge.className='mail-group-badge';groupBadge.textContent=group;groups.append(groupBadge);}
  tr.append(choose,cell(co?.company_name||'—'),cell(c.name||'姓名待补充'),location,cell(co?.role||'待核实'),email,sendState,groups,mailState);$('recipients').append(tr);
 }
 if(mailView==='drafts')draftBulk?.render();renderComposeCustomer(plan);applyMailView();
}
async function setAllowed(contact,value){
 const ids=new Set(emailContactScope([contact],contacts));
 await cloudRequest('rpc/freight_crm_set_mail_permission',{method:'POST',body:JSON.stringify({p_contact_id:contact.id,p_allowed:value,p_reason:value?null:'客户回复拒绝联系'})});
 contacts=contacts.map(c=>ids.has(c.id)?{...c,email_allowed:value}:c);
 for(const id of ids)selected.delete(id);
 render();
}
function stopProgressPolling(){progressGeneration++;if(progressTimer)clearTimeout(progressTimer);progressTimer=null;}
function showProgress(label,value,total,counts=''){
 $('queue-timing').hidden=true;$('send-progress-panel').hidden=false;$('send-progress-text').textContent=label;$('send-progress').max=Math.max(1,total);$('send-progress').value=Math.min(value,total);$('send-status-counts').textContent=counts;}
function countDelivery(rows){const counts={scheduled:0,sending:0,sent:0,failed:0,unknown:0,draft:0};for(const row of rows)counts[row.status]===undefined?counts.draft++:counts[row.status]++;return counts;}
function deliveryProgress(rows){
 const c=countDelivery(rows),done=c.sent+c.failed+c.unknown,rest=c.scheduled+c.sending;
 showProgress(`后台发送进度：已处理 ${done} / ${rows.length} 封`,done,rows.length,`服务器已接受 ${c.sent} · 排队 ${c.scheduled} · 发送中 ${c.sending} · 失败 ${c.failed} · 结果不确定 ${c.unknown}${c.draft?' · 未提交 '+c.draft:''}。服务器接受不代表客户已收到。`);
 const timing=mailQueueTiming(rows,queueQuota);
 $('queue-timing').textContent=timing;
 $('queue-timing').hidden=!timing;
 $('view-send-tasks').hidden=false;
 return rest;
}
async function readQueueQuota(){
 const day=chinaDayStart();
 const [health,rule,used]=await Promise.all([
  cloudRequest('rpc/freight_mail_queue_health',{method:'POST',body:'{}',signal:AbortSignal.timeout(5000)}).catch(()=>null),
  cloudRequest('freight_mail_rules?id=eq.1&select=daily_limit'),
  cloudCount('freight_mail_messages?select=id&status=in.(sending,sent,unknown)&send_started_at=gte.'+encodeURIComponent(day))
 ]);
 return {day,cap:rule?.[0]?.daily_limit,used,health,checkedAt:Date.now()};
}
function startProgressPolling(){
 stopProgressPolling();
 const generation=progressGeneration,accountEpoch=epoch;
 const active=()=>generation===progressGeneration&&accountEpoch===epoch&&$('preview-dialog').open;
 const poll=async()=>{
  if(!active())return;
  const ids=savedDrafts.filter(isActiveDelivery).map(m=>m.id);
  if(!ids.length)return;
  const quotaRequest=(!queueQuota||queueQuota.day!==chinaDayStart()||Date.now()-queueQuota.checkedAt>=20000)
   ?readQueueQuota().catch(()=>null):Promise.resolve(queueQuota);
  try{
   const byId=new Map();
   for(let i=0;i<ids.length;i+=100){
    const batch=ids.slice(i,i+100),rows=await cloudRequest('freight_mail_messages?id=in.'+encodeURIComponent('('+batch.join(',')+')')+'&select=id,status,error,scheduled_at,sent_at,delivery_status');
    if(!active())return;
    for(const row of rows)byId.set(row.id,row);
   }
   const quota=await quotaRequest;
   if(!active())return;
   queueQuota=quota;
   let changed=false;
   for(const m of [...savedDrafts,...mailSafety,...messages]){
    const row=byId.get(m.id);
    if(row&&Object.keys(row).some(key=>m[key]!==row[key])){Object.assign(m,row);changed=true;}
   }
   if(changed)render();
   if(!deliveryProgress(savedDrafts))return;
  }catch(e){if(active())$('send-status-counts').textContent='状态刷新暂时失败：'+e.message+'。可到发送任务页刷新查看。';}
  if(active())progressTimer=setTimeout(poll,5000);
 };
 progressTimer=setTimeout(poll,1500);
}
function showPreview(rows,drafts=[],adjustment=null){
 if(previewBusy)throw Error('正在保存或发送，请稍候。');
 stopProgressPolling();
 $('send-progress-panel').hidden=true;
 $('view-send-tasks').hidden=true;
 $('preview-skips').hidden=true;
 previewRows=rows;
 savedDrafts=drafts;
 queueQuota=null;
 draftSavePlan=null;
 previewAdjustment=adjustment;
 $('preview-recipient-search').value='';
 $('preview-recipients').open=false;
 $('preview-send-mode').value=rules.send_mode;
 $('preview-send-date').value=rules.default_scheduled_at?chinaInput(rules.default_scheduled_at):'';
 updatePreviewMode();
 $('preview-error').textContent='';
 renderPreviewRows();
 if(!$('preview-dialog').open)$('preview-dialog').showModal();
}
function canAdjustPreview(){return !!previewAdjustment&&!previewAdjustment.locked&&!previewBusy;}
function syncPreviewAdjustment(){
 const editable=canAdjustPreview();
 $('preview-recipients').hidden=!editable;
 for(const control of $('previews').querySelectorAll('.preview-recipient-remove'))control.hidden=!editable;
}
function renderPreviewRows(){
 const editable=canAdjustPreview(),companyMap=names(),list=$('previews');
 const collapsed=new Set([...list.querySelectorAll('details[data-contact-id]')].filter(detail=>!detail.open).map(detail=>detail.dataset.contactId));
 list.replaceChildren();
 for(const row of previewRows){
  const card=document.createElement('div'),details=document.createElement('details'),summary=document.createElement('summary'),pre=document.createElement('pre');
  card.className='preview-recipient';
  if(row.contact_id)details.dataset.contactId=row.contact_id;
  details.open=!collapsed.has(row.contact_id);
  summary.textContent=[previewAdjustment?.templateNames.get(row.contact_id),(row.supplier_id?supplierRows.find(s=>row.supplier_id===s.id)?.company_name:companyMap.get(row.company_id)?.company_name),row.recipient,row.subject].filter(Boolean).join(' · ');
  const content=mailContent(row.body);
  if(content.html){pre.style.whiteSpace='normal';pre.innerHTML=content.html;}else pre.textContent=content.text;
  details.append(summary,pre);if(content.html)hydrateLocalMailImages(details,{lazy:true});
  card.append(details);
  if(editable){
   const remove=button('移除',()=>{
    if(!canAdjustPreview())return;
    previewRows=previewRows.filter(current=>current!==row);
    renderPreviewRows();
    ($('previews').querySelector('.preview-recipient-remove')||$('preview-recipients').querySelector('summary')).focus();
   });
   remove.classList.add('preview-recipient-remove');
   remove.setAttribute('aria-label','移除 '+row.recipient);
   card.append(remove);
  }
  list.append(card);
 }
 $('preview-count').textContent='本次 '+previewRows.length+' 封'+(previewAdjustment?.skipped?' · 初始筛选跳过 '+previewAdjustment.skipped+' 条':'');
 $('send-batch').disabled=!configured||!previewRows.length||previewRows.some(row=>row.status&&row.status!=='draft');
 $('save-drafts').disabled=!previewRows.length||savedDrafts.length>0;
 if(editable&&$('preview-recipients').open)refreshPreviewAdditions();
 syncPreviewAdjustment();
}
function refreshPreviewAdditions(){
 if(!canAdjustPreview())return;
 const companyMap=names();
 const candidates=previewAdditions(previewRows,contacts,mailAuditRows(),previewAdjustment.options);
 previewAdjustment.candidates=candidates.map(contact=>({
  contact,label:[companyMap.get(contact.company_id)?.company_name,contact.name,contact.value].filter(Boolean).join(' · ')
 }));
 renderPreviewAdditions();
}
function renderPreviewAdditions(){
 if(!canAdjustPreview())return;
 const query=$('preview-recipient-search').value.trim().toLowerCase(),select=$('preview-recipient-choice'),previous=select.value;
 const matches=(previewAdjustment.candidates||[]).filter(({label})=>label.toLowerCase().includes(query));
 select.replaceChildren(new Option(matches.length?'选择邮箱':'没有可添加的邮箱',''));
 for(const {contact,label} of matches.slice(0,30))select.append(new Option(label,contact.id));
 if(matches.slice(0,30).some(({contact})=>contact.id===previous))select.value=previous;
 $('preview-recipient-add').disabled=!select.value;
 $('preview-recipient-feedback').textContent=matches.length>30?'显示前 30 个可添加的邮箱，可输入公司名或邮箱缩小范围。':'找到 '+matches.length+' 个可添加的邮箱。';
}
$('preview-recipients').addEventListener('toggle',()=>{if($('preview-recipients').open)refreshPreviewAdditions();});
$('preview-recipient-search').addEventListener('input',renderPreviewAdditions);
$('preview-recipient-choice').addEventListener('change',()=>{$('preview-recipient-add').disabled=!$('preview-recipient-choice').value;});
$('preview-recipient-add').addEventListener('click',()=>{
 if(!canAdjustPreview())return;
 const id=$('preview-recipient-choice').value;
 const contact=previewAdditions(previewRows,contacts,mailAuditRows(),previewAdjustment.options).find(item=>item.id===id);
 if(!contact){refreshPreviewAdditions();$('preview-error').textContent='此邮箱当前无法加入，请重新选择。';return;}
 try{
  previewRows.push(previewAdjustment.createRow(contact));
  $('preview-error').textContent='';
  renderPreviewRows();
  $('preview-recipient-feedback').textContent='已加入本次发送。';
  $('preview-recipient-search').focus();
 }catch(error){$('preview-error').textContent=error.message;}
});
async function openSaved(m){
 if(m.status==='draft'&&!fullMode&&!inlineMode)await loadQuickMetadata().catch(error=>{$('notice').textContent=error.message;});
 if(m.status==='draft'&&m.supplier_id){
  const reason=await checkSupplierRecipient(m.supplier_id,m.recipient);
  if(typeof reason!=='string'||reason)throw Error(reason||'无法确认供应商发送状态。');
 }
 if(m.body!=null){showPreview([m],[m]);return;}
 const e=epoch,user=currentUser()?.id,rows=await cloudRequest('freight_mail_messages?id=eq.'+encodeURIComponent(m.id)+'&select=*&limit=1');
 if(e!==epoch||user!==currentUser()?.id)return;
 if(!rows.length)throw Error('邮件记录已变化，请刷新后重试。');
 showPreview(rows,rows);
}
async function editSaved(m){
 if(m.status!=='draft')throw Error('只有未发送草稿可以编辑。');
 const account=currentUser()?.id,e=epoch;
 const [rows]=await Promise.all([cloudRequest('freight_mail_messages?id=eq.'+encodeURIComponent(m.id)+'&status=eq.draft&select=*&limit=1'),!fullMode&&!inlineMode?loadQuickMetadata().catch(error=>{$('notice').textContent=error.message;}):null]);
 if(e!==epoch||account!==currentUser()?.id)return;
 if(rows.length!==1)throw Error('草稿状态已变化，请刷新。');
 editingDraft=rows[0];$('draft-edit-recipient').textContent='收件人：'+editingDraft.recipient;
 $('draft-edit-subject').value=editingDraft.subject;draftEditor.set(editingDraft.body);
 $('draft-edit-dialog').showModal();$('draft-edit-subject').focus();
}
$('close-draft-edit').addEventListener('click',()=>{if(!savingDraftEdit)$('draft-edit-dialog').close();});
$('draft-edit-dialog').addEventListener('cancel',event=>{if(savingDraftEdit)event.preventDefault();});
$('draft-edit-dialog').addEventListener('close',()=>{editingDraft=null;draftEditor.clear();});
$('save-draft-edit').addEventListener('click',()=>guarded('save-draft-edit',async()=>{
 if(savingDraftEdit||!editingDraft)return;
 if(draftEditor.busy())throw Error('请等待本地图片插入完成。');
 const account=currentUser()?.id,e=epoch,draft=editingDraft;
 const path='freight_mail_messages?id=eq.'+encodeURIComponent(draft.id)+'&status=eq.draft';
 const payload=(draft.supplier_id?validateSupplierMail:validateMail)($('draft-edit-subject').value,draftEditor.get());
 savingDraftEdit=true;$('close-draft-edit').disabled=true;
 try{
  const current=await cloudRequest(path+'&select=subject,body&limit=1');
  if(e!==epoch||account!==currentUser()?.id)return;
  if(current.length!==1||current[0].subject!==draft.subject||current[0].body!==draft.body)throw Error('草稿内容或状态已变化，请关闭窗口后重新打开。');
  const rows=await cloudRequest(path,{method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify(payload)});
  if(e!==epoch||account!==currentUser()?.id)return;
  if(rows.length!==1||rows[0].id!==draft.id)throw Error('草稿已提交或保存未确认，请刷新。');
  messages=messages.map(m=>m.id===draft.id?rows[0]:m);
  $('draft-edit-dialog').close();draftBulk?.render();showPreview(rows,rows);
 }finally{savingDraftEdit=false;$('close-draft-edit').disabled=false;}
},'draft-edit-feedback'));
async function ensureDrafts(){
 if(savedDrafts.length===previewRows.length)return savedDrafts;
 const owner=currentUser()?.id,accountEpoch=epoch,total=previewRows.length;
 draftSavePlan??=createDraftSavePlan(previewRows,owner);
 const report=count=>showProgress(`正在保存草稿 ${count} / ${total} 封`,count,total,'草稿尚未提交后台发送。');
 $('preview-error').textContent='';
 report(savedDrafts.length);
 try{
  await persistDraftBatches({
   plan:draftSavePlan,saved:savedDrafts,request:cloudRequest,
   active:()=>accountEpoch===epoch&&currentUser()?.id===owner,
   onBatch:(rows,count)=>{messages.unshift(...rows.slice().reverse());report(count);}
  });
 }catch(error){
  if(accountEpoch===epoch){
   showProgress(`已确认保存 ${savedDrafts.length} / ${total} 封`,savedDrafts.length,total,'未提交发送。请在当前窗口点「保存草稿」继续。');
  }
  throw error;
 }
 if(accountEpoch!==epoch||currentUser()?.id!==owner)throw Error('页面或账号已变化，请到草稿列表核对。');
 inlineDirty=false;
 render();
 $('save-drafts').disabled=true;
 $('send-progress-text').textContent=`草稿已保存 ${savedDrafts.length} 封，可继续确认发送`;
 return savedDrafts;
}
async function sendBatch(){
 const test=previewRows.length===1&&previewRows[0].purpose==='测试';
 const mode=$('preview-send-mode').value,date=!test&&mode==='scheduled'?scheduleISO($('preview-send-date').value):null;
 await ensureDrafts();let submitted=0;const e=epoch;
 try{
  // Connection tests still use their dedicated server path.
  if(savedDrafts.length===1&&savedDrafts[0].purpose==='测试'){
   showProgress('正在提交测试邮件',0,1,'等待发信服务器响应。');const m=savedDrafts[0],result=await appRequest('/api/mail',{method:'POST',body:JSON.stringify({id:m.id})});Object.assign(m,result);submitted=1;deliveryProgress(savedDrafts);return;
  }
  const pending=savedDrafts.filter(m=>m.status==='draft');
  showProgress(`正在提交后台 0 / ${pending.length} 封`,0,pending.length,'提交完成后会继续显示实际发送状态。');
  for(let i=0;i<pending.length;i+=1000){
   if(e!==epoch)throw Error('页面或账号已变化，请刷新任务核对。');
   const batch=pending.slice(i,i+1000),result=await appRequest('/api/mail-batch',{method:'POST',body:JSON.stringify({ids:batch.map(m=>m.id),mode,...(date?{scheduled_at:date}:{})})});
   if(e!==epoch)throw Error('页面或账号已变化，请刷新任务核对。');
   if(!Array.isArray(result.results)||result.results.length!==batch.length||new Set(result.results.map(r=>r.id)).size!==batch.length||result.results.some(r=>!batch.some(m=>m.id===r.id)))throw Error('提交结果不完整，请刷新任务核对。');
   const errors=[];
   for(const item of result.results){const m=batch.find(m=>m.id===item.id);if(item.status==='scheduled'){Object.assign(m,item);submitted++;for(const c of contacts)if(c.value.trim().toLowerCase()===m.recipient.toLowerCase())selected.delete(c.id);}else errors.push(item.error||'未提交');}
   showProgress(`已提交后台 ${submitted} / ${pending.length} 封`,submitted,pending.length,`本批已处理 ${Math.min(i+batch.length,pending.length)} 封；未提交的邮件保留草稿。`);
   if(errors.length)throw Error(errors.length+' 封未提交，保留草稿：'+errors[0]);
  }
  deliveryProgress(savedDrafts);startProgressPolling();
 }catch(error){if(e===epoch){try{if(inlineMode){await loadInlineMail();if(selected.size)setMailView('compose');}else if(!supplierMode)mailSafety=await loadMailSafety();}catch{}}throw error;}
 finally{if(e===epoch){render();$('notice').textContent=`已确认提交 ${submitted} 封；后台任务可在“发送任务”查看。其余请核对草稿。`;$('preview-count').textContent=`已确认提交 ${submitted} 封`;if(submitted&&savedDrafts.some(m=>m.status==='draft'))deliveryProgress(savedDrafts);}}
}
async function updateContactRows(ids,data){
 for(let i=0;i<ids.length;i+=100){const batch=ids.slice(i,i+100),rows=await cloudRequest('freight_contacts?id=in.'+encodeURIComponent('('+batch.join(',')+')'),{method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify(data)});const map=new Map(rows.map(c=>[c.id,c]));contacts=contacts.map(c=>map.get(c.id)||c);if(rows.length!==batch.length){render();throw Error('部分记录未保存，请刷新后检查账号权限。');}}
}
function requireSelected(){const rows=contacts.filter(c=>selected.has(c.id));if(!rows.length)throw Error('请先选择邮箱。');return rows;}
async function editGroups(remove=false){const groups=groupNames($('group-names').value),buckets=new Map();for(const c of requireSelected()){const result=remove?(c.mail_groups||[]).filter(x=>!groups.includes(x)):[...new Set([...(c.mail_groups||[]),...groups])];if(result.length>20)throw Error('每条联系方式最多20个分组。');const key=JSON.stringify(result);buckets.set(key,[...(buckets.get(key)||[]),c.id]);}for(const [key,ids] of buckets)await updateContactRows(ids,{mail_groups:JSON.parse(key)});renderFilterOptions();render();$('notice').textContent=remove?'已从所选分组移除。':'已加入分组，刷新后仍可使用。';}
async function preparePreview(){
 if(editor.busy()||signatureEditor.busy())throw Error('请等待本地图片插入完成。');
 if(recipientLoadState!=='ready')throw Error('请等待发信记录和联系状态核对完成。');
 if(supplierMode){
  const e=epoch,user=currentUser()?.id,ids=supplierIds;
  const rows=await loadSupplierScope(ids,cloudRequest);
  if(e!==epoch||ids!==supplierIds||user!==currentUser()?.id||mailView!=='compose')return;
  supplierRows=rows;supplierPlan=planSupplierRecipients(ids,rows,supplierAdmission);showSupplierPlan(supplierPlan);
  if(!supplierPlan.ready.length)throw Error('没有可发送的供应商邮箱，请查看跳过原因。');
  const signature=outgoingSignature(),subject=$('subject').value,body=editor.get(),purpose=$('purpose').value;
  const preview=supplierPlan.ready.map(row=>buildSupplierMessage(row,purpose,subject,body,signature,$('template-language').value));
  showPreview(preview,[]);
  if(supplierPlan.skipped.length){
   $('skip-summary').textContent='跳过 '+supplierPlan.skipped.length+' 家（展开原因）';
   $('skip-rows').replaceChildren(...supplierPlan.skipped.map(row=>{const p=document.createElement('p');p.textContent=row.name+'：'+row.reason;return p;}));
   $('preview-skips').hidden=false;
  }
  return;
 }
 const map=names(),batch=currentPlan();
 if(!batch.rows.length)throw Error('请先选择可发送的收件邮箱。');
 const purpose=$('purpose').value,chosenSignature=outgoingSignature(),signature=purpose==='开发客户'?outreachSignature(chosenSignature):chosenSignature;
 const random=$('template-mode').value==='random';
 const pool=templatePool(templates,purpose,$('template-language').value).filter(t=>selectedTemplates.has(t.id));
 if(random&&!pool.length)throw Error('请至少勾选一个随机发送模板。');
 const current={name:'当前编辑内容',subject:$('subject').value,body:editor.get()},templateNames=new Map(),preparedRows=new Map();
 const createRow=contact=>{
  const recipient=contact.value.trim().toLowerCase(),prepared=preparedRows.get(contact.id);
  if(prepared?.recipient===recipient)return prepared;
  const template=random?assignTemplates([contact],pool)[0].template:current;
  const company=map.get(contact.company_id);
  const base=validateMail(personalise(template.subject,company,contact),personaliseBody(template.body,company,contact));
  const content=validateMail(base.subject,appendSignature(base.body,personaliseBody(signature,company,contact)));
  templateNames.set(contact.id,template.name);
  const row={company_id:contact.company_id,contact_id:contact.id,recipient,purpose,...content};
  preparedRows.set(contact.id,row);
  return row;
 };
 const options={onePerCompany:$('one-per-company').checked,...deliveryOptions()};
 showPreview(batch.rows.map(createRow),[],{createRow,templateNames,options,skipped:batch.skipped.length});
 $('skip-summary').textContent='初始筛选跳过 '+batch.skipped.length+' 条（展开查看原因）';
 $('skip-rows').replaceChildren();
 for(const item of batch.skipped){
  const p=document.createElement('p');
  p.textContent=item.contact.value+'：'+item.reason;
  $('skip-rows').append(p);
 }
 $('preview-skips').hidden=!batch.skipped.length;
}
async function guarded(id,fn,error='notice'){const b=$(id),previewOperation=['send-batch','save-drafts'].includes(id);if(previewOperation&&(previewBusy||!previewRows.length))return;if(previewOperation){previewBusy=true;if(previewAdjustment)previewAdjustment.locked=true;syncPreviewAdjustment();$('send-batch').disabled=true;$('save-drafts').disabled=true;$('close-preview').disabled=true;$('preview-send-mode').disabled=true;$('preview-send-date').disabled=true;}b.disabled=true;try{await fn();}catch(e){$(error).textContent=e.message;}finally{if(previewOperation){previewBusy=false;$('close-preview').disabled=false;$('preview-send-mode').disabled=false;$('preview-send-date').disabled=false;$('save-drafts').disabled=savedDrafts.length===previewRows.length;$('send-batch').disabled=id==='send-batch'||!configured||savedDrafts.some(m=>m.status!=='draft');}else b.disabled=false;}}
$('login-form').addEventListener('submit',async e=>{e.preventDefault();await guarded('login-button',async()=>{await login($('login-email').value,$('login-password').value);$('login-password').value='';authUI();await startMail();},'login-error');});
$('login-form').querySelector('button').id='login-button';
$('logout').addEventListener('click',async()=>{++epoch;loadController?.abort();historyController?.abort();historyController=null;lastHistoryScope='';historyReady=false;stopProgressPolling();try{await logout();}catch{}earlyCompose=false;quickMetadata=null;fullMode=false;newCustomerResult.textContent='';companies=[];contacts=[];messages=[];mailSafety=[];templates=[];configured=false;recipientLoadState='loading';selectedTemplates.clear();clearLocalImageCache();resetComposeSearch(true);$('template-pool').replaceChildren();$('template').replaceChildren();selected.clear();previewRows=[];savedDrafts=[];$('preview-dialog').close();$('mail-settings').close();$('draft-edit-dialog').close();$('template-tools').close();$('signature-tools').close();templateEditor.clear();editor.clear();signatureEditor.clear();loadedSignatureKey=null;paintedSignature=null;$('compose-signature-content').replaceChildren();$('compose-signature-content').hidden=true;$('compose-signature-state').textContent='';$('signature-enabled').checked=false;$('template-name').value='';$('subject').value='';setMailView('recipients');authUI();render();});
$('refresh').addEventListener('click',()=>{if(!supplierMode&&!inlineMode)void checkOutreachHold();if(mailView==='marketing')$('marketing-preview').click();else if(mailView==='drafts')void refreshVisibleHistory();else if(inlineMode||fullMode)load();else $('import-new-customers').click();});
$('browse-directory').addEventListener('click',()=>{clearRecipientFilters();load();});$('purpose').addEventListener('change',renderTemplates);$('template').addEventListener('change',useTemplate);
for(const id of ['search','crm-mail-search','stage','source','region','role','group','view-mode','one-per-company','recent-days']){
 const typing=['search','region','crm-mail-search'].includes(id);
 $(id).addEventListener(typing?'input':'change',()=>{clearTimeout(filterTimer);filterTimer=null;page=1;if(typing)filterTimer=setTimeout(()=>{filterTimer=null;render();},120);else render();});
}
$('retry-recipients').addEventListener('click',load);
function clearRecipientFilters(scope='sendable'){
 clearTimeout(filterTimer);filterTimer=null;
 for(const id of ['search','stage','source','region','role','group'])$(id).value='';
 $('view-mode').value=scope;page=1;
}
$('reset-filters').addEventListener('click',()=>{clearRecipientFilters();render();});
const newCustomerDate=$('new-customer-date'),newCustomerResult=$('new-customer-result');
function newCustomerToday(){return chinaInput(Date.now()).slice(0,10);}
newCustomerDate.value=newCustomerDate.max=newCustomerToday();
newCustomerDate.addEventListener('focus',()=>{newCustomerDate.max=newCustomerToday();});
newCustomerDate.addEventListener('input',()=>{newCustomerResult.textContent='';});
$('import-new-customers').addEventListener('click',async()=>{
 if(!currentUser()||recipientLoadState!=='ready'||importingNewCustomers)return;
 const day=newCustomerDate.value||newCustomerToday(),userId=currentUser()?.id;
 if(day>newCustomerToday()){newCustomerResult.textContent='不能选择未来的建档日期。';return;}
 importingNewCustomers=true;newCustomerDate.disabled=true;$('import-new-customers').disabled=true;newCustomerResult.textContent='正在读取新增客户…';
 const e=epoch;
 try{
  const [{scanned,companies:dayCompanies,contacts:dayContacts}]=await Promise.all([
   loadNewCustomerDirectory(day,cloudRequest,{signal:loadController?.signal}),
   fullMode?Promise.resolve():loadQuickMetadata()
  ]);
  if(e!==epoch||currentUser()?.id!==userId||mailView!=='recipients')return;
  directory();
  const prior=[...selected].map(id=>cachedDirectory.byContact.get(id)).filter(Boolean);
  const staged=[...new Map([...dayContacts,...prior].map(c=>[c.id,c])).values()];
  const rows=newCustomerRecipients(dayCompanies.map(c=>c.id),staged,dayCompanies,[],selected);
  if(rows.length){
   const accepted=new Set(rows.map(c=>c.company_id));
   const incoming=new Map(dayCompanies.filter(c=>accepted.has(c.id)).map(c=>[c.id,c]));
   const contactsById=new Map(contacts.map(c=>[c.id,c]));
   for(const c of rows)contactsById.set(c.id,c);
   const companiesById=new Map(companies.map(c=>[c.id,c]));
   for(const [id,c] of incoming)companiesById.set(id,c);
   contacts=[...contactsById.values()];companies=[...companiesById.values()];
   selected=selectRows(selected,rows);clearRecipientFilters('selected');renderFilterOptions();
  }
  newCustomerResult.textContent=scanned
   ?(rows.length?`${day} 建档 ${scanned} 家，已带入 ${rows.length} 个邮箱，保留原有选择。`:`${day} 建档 ${scanned} 家，没有可新加入的邮箱。已选、已联系与不符合发送条件的邮箱不会重复带入。`)
   :`${day} 没有新增客户，原有选择未更改。`;
  render();
 }catch(error){if(e===epoch&&currentUser()?.id===userId)newCustomerResult.textContent='带入失败：'+error.message;}
 finally{
  importingNewCustomers=false;newCustomerDate.disabled=false;$('import-new-customers').disabled=!currentUser()||recipientLoadState!=='ready';
  if(newCustomerResult.textContent==='正在读取新增客户…')newCustomerResult.textContent='';
 }
});
$('compose-preview').addEventListener('click',async()=>{const b=$('compose-preview');if(b.disabled)return;b.disabled=true;try{await preparePreview();}catch(e){$('notice').textContent=e.message;}finally{setPreviewReady(recipientLoadState==='ready');}});
$('clear-selection').addEventListener('click',()=>{selected.clear();render();});
function recipientChoiceReason(c,index,inlineReasons){
 const email=c.value.trim().toLowerCase();
 return inlineReasons?.get(c.id)||mailContactReason(c,index.blocked,index.companyFacts.get(c.company_id)?.excluded)
  ||(inlineBlocked.has(email)?'停发、退信或未允许联系':'');
}
function eligibleVisibleSelection(rows){
 const index=directory(),inlineReasons=inlineMode?new Map(inlinePlan(contacts).skipped.map(s=>[s.contact.id,s.reason])):null;
 return rows.filter(c=>!recipientChoiceReason(c,index,inlineReasons));
}
$('select-filtered').addEventListener('click',()=>{if(filterTimer||recipientLoadState!=='ready')return;selected=selectRows(selected,eligibleVisibleSelection(filtered()));render();});
$('select-all-page').addEventListener('change',()=>{if(filterTimer||recipientLoadState!=='ready'){render();return;}const rows=filtered().slice((page-1)*pager.size,page*pager.size),check=$('select-all-page').checked;selected=selectRows(selected,check?eligibleVisibleSelection(rows):rows,check);render();});

$('add-groups').addEventListener('click',()=>guarded('add-groups',()=>editGroups(false)));$('remove-groups').addEventListener('click',()=>guarded('remove-groups',()=>editGroups(true)));
$('classify-selected').addEventListener('click',()=>guarded('classify-selected',async()=>{const rows=requireSelected(),ids=[...new Set(rows.map(c=>c.company_id))],data={},region=$('region-value').value.trim(),role=$('role-value').value;if(region)data.region=region;if(role)data.role=role;if(!Object.keys(data).length)throw Error('请填写地区或选择客户类型。');for(let i=0;i<ids.length;i+=100){const batch=ids.slice(i,i+100),saved=await cloudRequest('freight_companies?id=in.'+encodeURIComponent('('+batch.join(',')+')'),{method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify(data)});const map=new Map(saved.map(c=>[c.id,c]));companies=companies.map(c=>map.get(c.id)||c);if(saved.length!==batch.length)throw Error('部分公司未保存，请刷新核对。');}renderFilterOptions();render();$('notice').textContent=`已更新 ${ids.length} 家公司的地区/类型。`;}));
$('preview-dialog').addEventListener('cancel',e=>{if(previewBusy)e.preventDefault();});$('preview-dialog').addEventListener('close',stopProgressPolling);$('close-preview').addEventListener('click',()=>$('preview-dialog').close());$('view-send-tasks').addEventListener('click',async()=>{$('preview-dialog').close();setMailView('drafts');});$('save-drafts').addEventListener('click',()=>guarded('save-drafts',ensureDrafts,'preview-error'));
$('send-batch').addEventListener('click',()=>guarded('send-batch',sendBatch,'preview-error'));
$('open-settings').addEventListener('click',()=>guarded('open-settings',async()=>{
 if(!fullMode)await loadQuickMetadata();
 if(recipientLoadState!=='ready')throw Error('请等待邮件设置加载完成。');
 fillRuleSettings();$('mail-settings').showModal();
}));$('close-settings').addEventListener('click',()=>$('mail-settings').close());
function previewTestMail(){if($('mail-settings').open)$('mail-settings').close();showPreview([{recipient:'benjamin@eurasiago.com',purpose:'测试',subject:'CRM飞书邮箱连接测试',body:'这是一封由Eurasiago CRM发送的连接测试邮件。'}]);}
$('test-mail').addEventListener('click',previewTestMail);
function fillManagerList(id=''){
 const select=$('manage-template');select.replaceChildren(new Option('新建模板',''));
 const options=[...templates,...supplierReferenceTemplates].filter(t=>!supplierMode||isSupplierPurpose(t.purpose));
 for(const [label,group] of [['客户模板',options.filter(t=>!isSupplierPurpose(t.purpose))],...supplierPurposes.map(p=>[p,options.filter(t=>t.purpose===p)])]){
  if(!group.length)continue;
  const list=document.createElement('optgroup');list.label=label;
  for(const t of group)list.append(new Option(t.name,t.id));select.append(list);
 }
 select.value=templates.some(t=>t.id===id)?id:'';
}
function setManagedTemplate(t=null,duplicate=false){
 const id=duplicate?'':t?.id||'';
 fillManagerList(id);
 $('template-name').value=t?.name?.replace(/^参考 · /,'').replace(/^\[(?:EN|中文)\]\s*/i,'')||'';
 $('manage-template-purpose').value=t?.purpose||$('purpose').value;
 $('manage-template-language').value=t?templateLanguage(t):$('template-language').value||$('signature-language').value;
 $('manage-template-subject').value=t?.subject||'';
 templateEditor.set(t?withoutLegacyTemplateSignature(t.body):'');
 $('update-template').hidden=!id;
 $('save-template').textContent=id?'另存为新模板':'保存新模板';
 $('template-feedback').textContent='';
}
async function openTemplateManager(t=null,duplicate=false){
 if(!fullMode&&!inlineMode)await loadQuickMetadata();
 setManagedTemplate(t,duplicate);
 if(!$('template-tools').open)$('template-tools').showModal();
 $('template-name').focus();
}
$('close-template-tools').addEventListener('click',()=>{if(!templateSaving)$('template-tools').close();});
$('template-tools').addEventListener('cancel',e=>{if(templateSaving)e.preventDefault();});
$('manage-template').addEventListener('change',()=>{
 const id=$('manage-template').value,t=templates.find(t=>t.id===id);
 const reference=supplierReferenceTemplates.find(t=>t.id===id);
 setManagedTemplate(t||reference,!!reference);
 if(reference)$('template-feedback').textContent='内置模板可另存并继续编辑。';
});
$('new-template').addEventListener('click',()=>{setManagedTemplate();$('template-name').focus();});
$('save-template').addEventListener('click',()=>guarded('save-template',()=>saveTemplate(false),'template-feedback'));
$('update-template').addEventListener('click',()=>guarded('update-template',()=>saveTemplate(true),'template-feedback'));
async function saveTemplate(update){
 if(templateSaving)return;
 if(templateEditor.busy())throw Error('请等待本地图片插入完成。');
 const id=$('manage-template').value;
 if(update&&!templates.some(t=>t.id===id))throw Error('请先选择已有模板。');
 const payload=templateEditorPayload({name:$('template-name').value,language:$('manage-template-language').value,purpose:$('manage-template-purpose').value,subject:$('manage-template-subject').value,body:templateEditor.get()});
 const user=currentUser()?.id;
 const path='freight_mail_templates'+(update?'?id=eq.'+encodeURIComponent(id):'');
 templateSaving=true;
 for(const key of ['manage-template','new-template','close-template-tools'])$(key).disabled=true;
 try{
  const result=await cloudRequest(path,{method:update?'PATCH':'POST',headers:{Prefer:'return=representation'},body:JSON.stringify(payload)});
  if(!user||currentUser()?.id!==user)return;
  if(result?.length!==1||!result[0]?.id||update&&result[0].id!==id)throw Error('模板保存未确认，请刷新后核对。');
  const saved=result[0];templates=update?templates.map(t=>t.id===id?saved:t):[...templates,saved];
  renderTemplates();setManagedTemplate(saved);
  $('template-feedback').textContent=update?'已保存修改。':'已新建模板。';
 }finally{
  templateSaving=false;
  for(const key of ['manage-template','new-template','close-template-tools'])$(key).disabled=false;
 }
}
function fillRuleSettings(){$('batch-limit').value=rules.batch_limit;$('daily-limit').value=rules.daily_limit;$('rule-send-mode').value=rules.send_mode;$('rule-send-date').value=rules.default_scheduled_at?chinaInput(rules.default_scheduled_at):'';$('rule-date-label').hidden=rules.send_mode!=='scheduled';}
function updatePreviewMode(){const test=previewRows.length===1&&previewRows[0].purpose==='测试',scheduled=!test&&$('preview-send-mode').value==='scheduled';$('preview-send-mode').closest('label').hidden=test;$('preview-date-label').hidden=!scheduled;$('send-batch').textContent=test?'确认发送到自己邮箱':scheduled?'确认定时发送':'确认后台发送';}
$('rule-send-mode').addEventListener('change',()=>{$('rule-date-label').hidden=$('rule-send-mode').value!=='scheduled';});$('preview-send-mode').addEventListener('change',updatePreviewMode);
$('send-rules-form').addEventListener('submit',async e=>{e.preventDefault();await guarded('save-rules',async()=>{const data=validateRules(Object.fromEntries(new FormData(e.currentTarget)));const saved=await cloudRequest('freight_mail_rules?id=eq.1',{method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify(data)});if(saved.length!==1)throw Error('规则保存失败。');rules=saved[0];$('rules-error').textContent='规则已保存。';},'rules-error');});
function openComposer(){if(!selected.size){$('notice').textContent='请先批量选择客户邮箱。';return;}if(!currentPlan().rows.length){$('notice').textContent='所选邮箱均被跳过，请检查联系许可、状态或近期发送记录。';return;}setMailView('compose');$('composer-summary').textContent=$('selection-summary').textContent;($('template-mode').value==='random'?$('template-library'): $('subject')).focus();}
$('prepare-send').addEventListener('click',openComposer);
$('back-recipients').addEventListener('click',()=>setMailView('recipients'));
$('open-template-tools').addEventListener('click',()=>guarded('open-template-tools',()=>openTemplateManager(templates.find(t=>t.id===$('template').value))));
$('new-template-from-list').addEventListener('click',()=>guarded('new-template-from-list',()=>openTemplateManager()));
function openSignatureSettings(){loadSignature();$('signature-tools').showModal();$('signature-language').focus();}
$('open-signature-tools').addEventListener('click',openSignatureSettings);
$('edit-compose-signature').addEventListener('click',openSignatureSettings);
$('signature-tools').addEventListener('close',renderComposeSignature);
$('close-signature-tools').addEventListener('click',()=>$('signature-tools').close());
draftBulk=installDraftBulk({getMessages:()=>messages,getContacts:()=>contacts,getCompanies:()=>companies,getRules:()=>rules,getEpoch:()=>epoch,isConfigured:()=>configured,isHistoryLoading:()=>!!historyController,isHistoryReady:()=>historyReady,loadDraftInputs,openSaved,editSaved,
 async setReply(m,value){if(value==='拒绝联系'&&!m.supplier_id){if(recipientLoadState!=='ready'||!fullMode){await load();if(recipientLoadState!=='ready')throw Error('无法完整核对邮箱停发范围。');}const contact=contacts.find(c=>c.id===m.contact_id);if(!contact)throw Error('未找到相关客户邮箱，无法同步停发。');await setAllowed(contact,false);}await cloudRequest('freight_mail_messages?id=eq.'+encodeURIComponent(m.id),{method:'PATCH',body:JSON.stringify({reply_status:value})});m.reply_status=value;},
 async cancel(m){await appRequest('/api/mail',{method:'POST',body:JSON.stringify({id:m.id,action:'cancel'})});m.status='draft';m.scheduled_at=null;render();},
 async reloadMessages(){await refreshVisibleHistory();}
});
installMailVerification({buttonId:'verify-selected',getContacts:()=>contacts,getEpoch:()=>epoch,getScopes:()=>{
 const draftView=mailView==='drafts',ids=draftView?new Set(draftBulk.getSelectedContactIds()):selected,group=draftView?$('draft-group').value:$('group').value;
 const scopes=[{value:'selected',label:draftView?'已选草稿的邮箱':'已选邮箱',rows:contacts.filter(c=>ids.has(c.id))}];
 if(group)scopes.push({value:'group',label:'当前分组：'+(group==='__ungrouped'?'未分组':group),rows:directory().filter({group})});
 const visibleIds=draftView?new Set(draftBulk.getVisibleContactIds()):null;scopes.push({value:'filtered',label:'全部筛选结果',rows:draftView?contacts.filter(c=>visibleIds.has(c.id)):filtered()});return scopes;
},applyRows:rows=>{const map=new Map(rows.map(c=>[c.id,c]));contacts=contacts.map(c=>map.get(c.id)||c);},render});
$('history-scope').addEventListener('change',refreshVisibleHistory);
$('history-retry').onclick=refreshVisibleHistory;
$('load-draft-groups').onclick=()=>guarded('load-draft-groups',load);
const entry=new URLSearchParams(location.search);
if(!inlineMode&&entry.get('view')==='drafts'){mailView='drafts';const state=entry.get('state');if(['draft','queue','sent','issues','failed','unknown','bounce'].includes(state))$('draft-status').value=state==='issues'?'unknown':state;}
for(const purpose of supplierPurposes)$('manage-template-purpose').append(new Option(purpose,purpose));
if(supplierMode){
 mailView='compose';
 $('composer-summary').textContent='供应商邮件 · 每家单独发一封';
 $('purpose').replaceChildren(...supplierPurposes.map(p=>new Option(p,p)));
 $('compose-customer').hidden=true;
 $('back-recipients').hidden=true;
 document.querySelector('[data-mail-view="recipients"]').hidden=true;
 $('template-library').querySelector('p').hidden=true;
 $('template-mode').value='single';
 $('template-mode').closest('label').hidden=true;
}else if(inlineMode)mailView='recipients';
if(inlineMode||supplierInline)for(const event of ['input','change'])$('compose-panel').addEventListener(event,()=>{inlineDirty=true;});





function currentPlan(){
 if(!selected.size)return {rows:[],skipped:[]};
 const {order}=directory();
 const chosen=[...selected].sort((a,b)=>order.get(a)-order.get(b)).map(id=>cachedDirectory.byContact.get(id)).filter(Boolean);
 return outreachPlan(chosen,contacts,mailAuditRows(),{onePerCompany:$('one-per-company').checked,...deliveryOptions()});}
function applyHandoff(){
 if(new URLSearchParams(location.search).get('from')!=='acquisition')return;
 const handoff=readHandoff();
 const rows=handoffContacts(handoff,currentUser()?.id,contacts);
 if(!rows){$('handoff-summary').textContent='选择已过期或账号不一致，请回到获客列表重新选择。';return;}
 selected=new Set(rows.map(c=>c.id));if(!earlyCompose)mailView='recipients';$('view-mode').value='selected';$('purpose').value='开发客户';
 const withEmail=new Set(rows.map(c=>c.company_id));$('handoff-summary').textContent=`已带入 ${handoff.companyIds.length} 家客户、${rows.length} 条邮箱；${handoff.companyIds.filter(id=>!withEmail.has(id)).length} 家无邮箱，可返回客户目录补全。同一家公司可选择多个邮箱，相同邮箱自动去重。`;
 sessionStorage.removeItem('mail-acquisition-selection');history.replaceState(null,'','/mail.html');
}

function renderTemplatePool(){
 const pool=templatePool(templates,$('purpose').value,$('template-language').value),random=$('template-mode').value==='random';$('template-pool').replaceChildren();if(!supplierMode)$('template-library').open=random;for(const element of document.querySelectorAll('.single-content'))element.hidden=random;
 for(const t of pool){
  const card=document.createElement('div'),details=document.createElement('details'),summary=document.createElement('summary');
  const label=document.createElement('label'),check=document.createElement('input');
  check.type='checkbox';check.checked=selectedTemplates.has(t.id);check.hidden=!random;
  check.setAttribute('aria-label','随机发送使用 '+t.name);
  check.onchange=()=>{check.checked?selectedTemplates.add(t.id):selectedTemplates.delete(t.id);updateTemplateCount();};
  label.append(check,document.createTextNode(t.name));summary.append(label);
  const title=document.createElement('p'),body=document.createElement('div');
  title.textContent=t.subject;
  const content=mailContent(t.body);
  if(content.html)body.innerHTML=content.html;else{body.textContent=content.text;body.style.whiteSpace='pre-wrap';}
  details.append(summary,title,body);
  const actions=document.createElement('div');actions.className='template-card-actions';
  actions.append(button('套用',()=>{
   $('template-mode').value='single';renderTemplatePool();$('template').value=t.id;useTemplate();$('subject').focus();
  }));
  const saved=templates.some(row=>row.id===t.id);
  actions.append(button(saved?'修改':'另存为模板',()=>openTemplateManager(t,!saved)));
  card.append(details,actions);$('template-pool').append(card);hydrateLocalMailImages(details,{lazy:true});
 }
 updateTemplateCount();
}
function updateTemplateCount(){if(supplierMode){$('template-pool-summary').textContent='';return;}const count=templatePool(templates,$('purpose').value,$('template-language').value).filter(t=>selectedTemplates.has(t.id)).length;$('template-pool-summary').textContent=$('template-mode').value==='random'?`已勾选 ${count} 个模板 · 点击预览生成本次分配，再次生成预览会重新分配。`:'当前使用下方编辑内容；切换随机模式后可勾选多个模板。';}
$('template-mode').onchange=renderTemplatePool;

function signatureKey(){return 'eurasiago-mail-signature:'+currentUser()?.id+':'+$('signature-language').value;}
function loadSignature(){
 const key=signatureKey();if(!currentUser()||loadedSignatureKey===key)return;
 loadedSignatureKey=key;
 try{
  const settings=signaturePreference(JSON.parse(localStorage.getItem(key)||'null'));
  signatureEditor.set(settings.body);
  $('signature-enabled').checked=settings.enabled;
  if(settings.isDefault)$('signature-feedback').textContent='已启用默认签名，可修改或关闭。';
 }catch{signatureEditor.clear();$('signature-enabled').checked=false;}
 renderComposeSignature();
}
function readSignature(){
 const root=$('signature-body');
 if(!root.textContent.trim()&&!root.querySelector('img'))return '';
 return signatureEditor.get();
}
function outgoingSignature(){return $('signature-enabled').checked?readSignature():'';}
function renderComposeSignature(){
 if(mailView!=='compose'||!currentUser())return;
 const panel=$('compose-signature-content'),status=$('compose-signature-state');
 try{
  const signature=outgoingSignature();
  const message=signature?'已自动带入':$('signature-enabled').checked?'签名为空':'未启用';
  if(status.textContent!==message)status.textContent=message;
  if(paintedSignature===signature)return;
  panel.replaceChildren();
  panel.hidden=!signature;
  if(signature){
   const content=mailContent(signature);
   if(content.html)panel.innerHTML=content.html;
   else panel.textContent=content.text;
   hydrateLocalMailImages(panel);
  }
  paintedSignature=signature;
 }catch{
  paintedSignature=null;panel.replaceChildren();panel.hidden=true;
  status.textContent='请检查签名内容';
 }
}
$('signature-language').addEventListener('change',loadSignature);
$('save-signature').addEventListener('click',()=>{
 if(!currentUser())return;
 try{
  if(signatureEditor.busy())throw Error('请等待签名图片插入完成。');
  const body=readSignature(),enabled=$('signature-enabled').checked;
  if(enabled&&!body)throw Error('请填写签名内容，或关闭「使用此签名」。');
  localStorage.setItem(signatureKey(),JSON.stringify({body,enabled}));
  $('signature-feedback').textContent='此语言签名已保存。';renderComposeSignature();
 }catch(error){$('signature-feedback').textContent=error.message||'签名保存失败，请检查浏览器存储设置。';}
});
$('test-signature').addEventListener('click',()=>guarded('test-signature',async()=>{
 if(signatureEditor.busy())throw Error('请等待签名图片插入完成。');
 if(!fullMode&&!inlineMode)await loadQuickMetadata();
 const signature=readSignature();if(!signature)throw Error('请先填写签名或插入签名图片。');
 const body=appendSignature('这是一封来自 Eurasiago CRM 的签名显示测试。',signature);
 const row={recipient:'benjamin@eurasiago.com',purpose:'测试',...validateMail('CRM 签名测试',body)};
 $('signature-tools').close();showPreview([row]);
},'signature-feedback'));
$('template-language').addEventListener('change',()=>{if($('template-language').value){$('signature-language').value=$('template-language').value;loadSignature();}renderTemplates();});

// Marketing never calls a send endpoint. Drafts use the usual review and quota checks.
if(!supplierMode&&!inlineMode){
 const panel=$('marketing'),status=$('marketing-status'),list=$('marketing-results'),approve=$('marketing-approve');
 $('marketing-tab').hidden=false;
 let snapshot=null,removeEntry;
 function resetMarketing(){
  snapshot=null;
  list.replaceChildren();
  status.textContent='';
  approve.hidden=true;
  $('marketing-source').value='';
 }
 $('logout').addEventListener('click',resetMarketing);
 const cap=$('marketing-cap');
 const candidates=$('marketing-candidates'),summary=$('marketing-candidate-status');
 const search=$('marketing-search'),matches=$('marketing-matches'),forecast=$('marketing-forecast');
 function filterCandidates(){
  const term=search.value.trim().toLowerCase();
  let visible=0,checked=0,hidden=0;
  for(const label of candidates.children){
   label.hidden=!label.textContent.toLowerCase().includes(term);
   if(!label.hidden)visible++;
   if(label.firstChild.checked){checked++;if(label.hidden)hidden++;}
  }
  matches.textContent='显示 '+visible+' / '+candidates.childElementCount+' 家 · 已选 '+checked+' 家'+(hidden?'（其中 '+hidden+' 家未显示）':'');
 }
 search.oninput=filterCandidates;
 candidates.onchange=filterCandidates;
 let revision=0;
 async function syncContacts(){
  const version=++revision,session=epoch;
  candidates.replaceChildren();
  matches.textContent=search.value='';
  summary.textContent='正在同步客户资源…';
  try{
   const rows=await cloudRequest('rpc/freight_marketing',{method:'POST',body:JSON.stringify({p_action:'candidates',p_lane:$('marketing-lane').value})});
   if(version!==revision||session!==epoch)return;
   summary.textContent='客户资源 · '+$('marketing-lane').value+' · '+rows.length+' 家候选，点击核实';
   for(const row of rows){
    const label=document.createElement('label'),box=document.createElement('input');
    box.type='checkbox';box.value=row.id;
    label.append(box,[row.region,row.company_name,row.recipient].join(' · '));
    candidates.append(label);
   }
   filterCandidates();
  }catch(error){if(version===revision)summary.textContent='同步失败，点击重试 · '+error.message;}
 }
 $('marketing-lane').onchange=syncContacts;
 $('marketing-reload').onclick=syncContacts;
 $('logout').addEventListener('click',()=>{revision++;candidates.replaceChildren();matches.textContent=forecast.textContent=search.value='';});
 panel.addEventListener('activate',()=>{$('marketing-preview').click();void syncContacts();});
 for(const action of ['preview','history','add','remove','approve','limit','pause','sync']){
  async function runAction(removeRow=null){
   const session=epoch;
   const body={p_action:action};
   const buttons=panel.querySelectorAll('button');
   try{
    if(action==='sync'){
     body.p_action='add';
     body.p_ids=[...candidates.querySelectorAll('input:checked')].map(el=>el.value);
     if(!body.p_ids.length)throw Error('请勾选已核实许可的候选邮箱。');
     body.p_lane=$('marketing-lane').value;
     body.p_evidence=$('marketing-source').value.trim();
     if(body.p_evidence.length<4)throw Error('请填写营销许可来源、日期与范围。');
     if(!confirm('确认已核实这 '+body.p_ids.length+' 个邮箱的线路营销许可？'))return;
    }
    if(action==='add'||action==='remove'){
     body.p_ids=removeRow?[removeRow.id]:requireSelected().map(c=>c.id);
     if(action==='add'){
      body.p_lane=$('marketing-lane').value;
      body.p_evidence=$('marketing-source').value.trim();
      if(body.p_evidence.length<4)throw Error('请填写营销许可来源、日期与范围。');
     }
     if(!confirm(removeRow?'从本周清单移出 '+removeRow.recipient+'？':(action==='add'?'确认已核实所选邮箱具有该线路营销资格，登记':'确认移出')+body.p_ids.length+' 个邮箱？'))return;
    }
    if(action==='limit'){
     if(cap.disabled||!cap.reportValidity())return;
     body.p_limit=cap.valueAsNumber;
    }
    if(action==='pause'&&!confirm('暂停本周未发送的邮件？已开始发送的邮件无法撤回。'))return;
    if(action==='approve'){
     const n=snapshot.filter(row=>!row.enabled&&!row.reason).length;
     if(!confirm('确认已核对邮件正文和清单，为 '+n+' 个邮箱开启本周每日自动发送？每天 09:00 按已保存额度执行，无需再次审核。'))return;
     body.p_action='enable_week';
     body.p_snapshot=snapshot;
    }
    buttons.forEach(b=>b.disabled=true);
    approve.hidden=true;
    list.replaceChildren();
    forecast.textContent='';
    status.textContent='正在核对名单…';
    const data=await cloudRequest('rpc/freight_marketing',{method:'POST',body:JSON.stringify(body)});
    if(session!==epoch)return;
    if(action==='history'){
     status.textContent=data.length?'按日和线路统计，已发送不代表送达。':'暂无营销发送记录。';
     for(const row of data){
      const li=document.createElement('li');
      li.textContent=`${row.run_day} · ${row.lane}　生成 ${row.total}　已发送 ${row.sent}　失败或不明 ${row.errors}　回复 ${row.replies}`;
      list.append(li);
     }
     return;
    }
    if(['sync','add','remove'].includes(action))void syncContacts();
    cap.value=data.limit;
    snapshot=data.items;
    const count=snapshot.filter(row=>!row.reason).length;
    const active=snapshot.filter(row=>row.enabled&&!row.reason).length;
    const {capacity,slots,next}=weekCapacity(data.week,data.limit);
    approve.hidden=count===active||slots===0;
    forecast.textContent=slots?'下次计划 '+next+' 09:00 · 本周预计剩余 '+slots+' 次，按营销额度最多 '+capacity+' 封。实际发送还受系统总额度限制。'+
     (count>capacity?' 若全部开启，至少 '+(count-capacity)+' 家本周排不下。':''):'本周计划时间已过，下周请重新选择。';
    const change=action==='sync'?'已加入本周清单。':action==='limit'?'每日额度已保存为 '+data.limit+' 封。':action==='remove'?'已移出。':action==='add'?'已登记。':'';
    status.textContent=change+data.week+' 开始的一周 · 已开启 '+active+'，待确认 '+(count-active)+'，已处理或排除 '+(snapshot.length-count)+'。'+
     (action==='pause'?'已暂停。':!snapshot.length?'清单为空，不会发送。':'仅已开启的邮箱会在下一次定时任务中参与发送。');
    for(const row of snapshot){
     const li=document.createElement('li');
     li.textContent=[row.lane,row.company,row.recipient,row.reason||(row.enabled?'已开启':'待确认')].join(' · ');
     const remove=document.createElement('button');
     remove.type='button';remove.className='secondary';remove.textContent='移出';
     remove.setAttribute('aria-label','移出 '+row.recipient);
     remove.onclick=()=>removeEntry(row);
     li.append(' ',remove);
     list.append(li);
    }

   }catch(error){if(session===epoch)status.textContent=error.message;}
   finally{buttons.forEach(b=>b.disabled=false);}
  }
  $('marketing-'+action).onclick=()=>runAction();
  if(action==='remove')removeEntry=runAction;
 }
}

applyMailView();authUI();if(currentUser())startMail();
