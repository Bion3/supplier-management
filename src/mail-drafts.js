import {mailTaskBatches,taskMatch} from './mail-task-model.js';
import {createListFilters} from './list-filters.js';
import {appRequest,cloudRequest} from './cloud.js';
import {addPagerAfter} from './pagination.js';
import {mailContactReason,validEmail,validateMail} from './mail-model.js';
import {mailContent} from './mail-content.js';
import {hydrateLocalMailImages} from './mail-local-images.js';
import {scheduleISO,chinaInput} from './mail-rules.js';
import {mailExclusionReason} from './crm-model.js';
export function draftSendPlan(rows,contacts,companies=[]){
 const byCompany=new Map(companies.map(c=>[c.id,c]));
 const byId=new Map(contacts.map(c=>[c.id,c])),blocked=new Set(contacts.filter(c=>c.channel==='邮箱'&&c.email_allowed===false).map(c=>c.value.trim().toLowerCase()));
 const seen=new Set(),eligible=[],skipped=[];
 for(const m of rows){
  const email=String(m.recipient||'').trim().toLowerCase(),contact=byId.get(m.contact_id);let reason='';
  if(m.status!=='draft')reason='不是待发送草稿';
  else if(m.supplier_id)reason='供应商邮件请逐封查看并发送';
  else if(byCompany.size&&mailExclusionReason(byCompany.get(m.company_id)))reason=mailExclusionReason(byCompany.get(m.company_id));
  else if(!validEmail(email))reason='邮箱格式无效';
  else if(!contact||contact.company_id!==m.company_id||contact.channel!=='邮箱'||contact.value.trim().toLowerCase()!==email)reason='联系人不匹配';
  else if(mailContactReason(contact,blocked))reason=mailContactReason(contact,blocked);
  else if(seen.has(email))reason='重复邮箱';
  else{try{validateMail(m.subject,m.body);}catch(e){reason=e.message;}}
  if(reason)skipped.push({row:m,reason});else{seen.add(email);eligible.push(m);}
 }
 return {eligible,skipped};
}
export function mailStateMatches(status,state,deliveryStatus){return !state||state==='queue'&&['scheduled','sending'].includes(status)||state==='issues'&&(['failed','unknown'].includes(status)||deliveryStatus?.startsWith('bounce_'))||status===state;}
export const BULK_REVIEW_LIMIT=200;
export function bulkReviewDecision(row,state){
 if(row.sent_at||row.message_id||row.delivery_status?.startsWith('bounce_'))return null;
 if(state==='unknown'&&row.status==='unknown'&&row.send_stage!=='accepted'&&row.send_stage!=='reviewed_sent')return 'confirmed_unsent';
 if(state==='failed'&&row.status==='failed'&&(row.send_stage==='preparing'||row.error==='正文图片无法读取，请核对图片后重新建立草稿。'))return 'prepare_failed';
 return null;
}
export function installDraftBulk(ctx){
 const $=id=>document.getElementById(id),chosen=new Set(),reviewChosen=new Set();let page=1,pageRows=[],visible=[],busy=false,previewIds=[],previewInputs=null,batchMode=false,batchKey='';
 const pager=addPagerAfter($('history').closest('.table-wrap'),'mail-history',value=>{page=value;render();});
 const extraFilters=createListFilters('history',[
 {id:'reply',label:'回复状态',type:'select',options:[['待回复','待回复'],['已回复','已回复'],['无需求','无需求'],['拒绝联系','拒绝联系']],get:r=>r.reply_status||'待回复'},
 {id:'from',label:'创建日期从',type:'from',get:r=>chinaInput(r.created_at)},
 {id:'until',label:'创建日期至',type:'until',get:r=>chinaInput(r.created_at)}
 ],()=>{page=1;reviewChosen.clear();render();},{existing:$('draft-more-filters')});
 const statusLabels={draft:'草稿',scheduled:'已安排后台发送',sending:'发送处理中',sent:'服务器已接受',failed:'失败',unknown:'结果不确定，请核查'};
 const td=text=>{const cell=document.createElement('td');cell.textContent=text??'';return cell;};
 const deliveryCell=m=>{
  const bounce=m.delivery_status?.startsWith('bounce_'),cell=td(''),badge=document.createElement('span');
  const tone=bounce?'danger':({draft:'neutral',scheduled:'info',sending:'info',sent:'good',failed:'danger',unknown:'warning'}[m.status]||'neutral');
  badge.className='workflow-status workflow-status--'+tone;
  badge.textContent=bounce?'已退信 · 地址已暂停':statusLabels[m.status]||m.status||'—';cell.append(badge);return cell;
 };
 const button=(text,fn)=>{const b=document.createElement('button');b.type='button';b.className='secondary';b.textContent=text;b.addEventListener('click',async()=>{b.disabled=true;try{await fn();}catch(e){$('notice').textContent=e.message;}finally{b.disabled=false;}});return b;};
 async function review(message,decision){
  const labels={confirmed_sent:'确认已发',confirmed_unsent:'确认未发并退回草稿',prepare_failed:'退回草稿'};
  const reason=window.prompt(labels[decision]+' · '+message.recipient+'\n请填写核对依据（2–500字）');
  if(reason===null)return;
  if(reason.trim().length<2||reason.trim().length>500)throw Error('请填写2–500字的核对依据。');
  await cloudRequest('rpc/freight_mail_review',{method:'POST',body:JSON.stringify({
   p_id:message.id,p_attempt:message.attempt_id||null,p_started:message.send_started_at||null,
   p_decision:decision,p_reason:reason.trim()
  })});
  await ctx.reloadMessages();
 }
 const reviewable=m=>bulkReviewDecision(m,$('draft-status').value);
 async function bulkReview(){
  if(busy||!ctx.isHistoryReady()||ctx.isHistoryLoading?.())return;
  const state=$('draft-status').value,rows=visible.filter(m=>reviewChosen.has(m.id)&&bulkReviewDecision(m,state));
  if(!rows.length||rows.length>BULK_REVIEW_LIMIT)return;
  const decision=bulkReviewDecision(rows[0],state),epoch=ctx.getEpoch();
  const title=decision==='confirmed_unsent'?'批量确认未发并退回草稿':'批量退回提交前失败的草稿';
  const scope=batchKey?'所选批次':'当前筛选';
  const raw=window.prompt(title+' · '+scope+' · '+rows.length+' 封\n只退回草稿，不发送。请填写核对依据（2–500字）。');
  if(raw===null)return;
  const reason=raw.trim();if(reason.length<2||reason.length>500)throw Error('请填写2–500字的核对依据。');
  if(!window.confirm('确认将'+scope+'中勾选的 '+rows.length+' 封退回草稿？不会自动发送。'))return;
  if(epoch!==ctx.getEpoch())return;
  busy=true;render();
  let applied=false;
  try{
   const count=await cloudRequest('rpc/freight_mail_bulk_review',{method:'POST',body:JSON.stringify({
    p_rows:rows.map(m=>({id:m.id,attempt:m.attempt_id??null,started:m.send_started_at??null})),p_decision:decision,p_reason:reason
   })});
   if(count!==rows.length)throw Error('核对结果未确认。');
   applied=true;
   if(epoch!==ctx.getEpoch())return;
   reviewChosen.clear();
   await ctx.reloadMessages();
   $('notice').textContent='已退回草稿 '+count+' 封，未发送。';
  }catch(e){
   if(epoch===ctx.getEpoch()){$('notice').textContent=(applied?'已退回草稿；列表刷新失败。':'批量结果未确认：'+e.message)+' 请刷新发送任务后再操作。';reviewChosen.clear();}
  }finally{busy=false;if(epoch===ctx.getEpoch())render();}
 }
 function setTaskMode(group,key=''){
  batchMode=group;batchKey=key;page=1;chosen.clear();reviewChosen.clear();extraFilters.clear();
  $('draft-status').value='';$('draft-search').value='';$('draft-group').value='';
  render();
 }
 function renderBatches(messages,ready){
  $('task-batches').setAttribute('aria-pressed',String(batchMode));
  $('task-individual').setAttribute('aria-pressed',String(!batchMode));
  $('task-records').hidden=batchMode;
  $('task-batch-list').hidden=!batchMode;
  if(!batchMode)return;
  const list=$('task-batch-list');list.replaceChildren();
  if(!ready)return;
  const groups=mailTaskBatches(messages);
  for(const g of groups){
   const row=document.createElement('div');row.className='mail-task-batch';
   const title=document.createElement('strong');title.textContent=chinaInput(g.first).replace('T',' ')+' · '+g.rows.length+' 封';
   const c=g.counts,desc=document.createElement('span');desc.textContent=`草稿 ${c.draft} · 排队/处理中 ${c.queue} · 服务器已接收 ${c.sent} · 失败 ${c.failed} · 待核实 ${c.unknown}${c.bounce?' · 退信 '+c.bounce:''}`;
   const view=button('查看本批',()=>setTaskMode(false,g.key));row.append(title,desc,view);list.append(row);
  }
  if(groups.length){const scope=document.createElement('p');scope.className='mail-section-note';scope.textContent='封数按当前历史范围显示；草稿、排队及异常始终保留。';list.append(scope);}
  if(!groups.length){const empty=document.createElement('p');empty.textContent='这个范围没有已识别批次。较早的散件仍可在「单封记录」查看。';list.append(empty);}
 }
 $('task-batches').onclick=()=>setTaskMode(true);
 $('task-individual').onclick=()=>setTaskMode(false);
 function render(){
  const ready=ctx.isHistoryReady(),locked=busy||!ready||ctx.isHistoryLoading?.(),allMessages=ctx.getMessages(),contacts=ctx.getContacts(),byId=new Map(contacts.map(c=>[c.id,c])),group=$('draft-group').value;
  renderBatches(allMessages,ready);
  const groupRows=batchKey?mailTaskBatches(allMessages).find(g=>g.key===batchKey)?.rows??[]:allMessages;
  const messages=groupRows;
  $('draft-group').replaceChildren(new Option('全部分组',''));
  for(const value of [...new Set(contacts.flatMap(c=>c.mail_groups||[]))].sort())$('draft-group').append(new Option(value,value));
  $('draft-group').value=group;if($('draft-group').selectedIndex<0)$('draft-group').value='';
  const q=$('draft-search').value.trim().toLowerCase(),state=$('draft-status').value;
  const scoped=messages.filter(m=>(!$('draft-group').value||(byId.get(m.contact_id)?.mail_groups||[]).includes($('draft-group').value))&&[m.recipient,m.subject].join(' ').toLowerCase().includes(q));
  visible=extraFilters.apply(scoped.filter(m=>taskMatch(m,state)));
  const labels={'':batchKey?'本批全部':'全部',draft:'草稿',queue:'排队中',sent:'服务器已接收',failed:'明确失败',unknown:'待核实',bounce:'退信'};
  for(const button of document.querySelectorAll('[data-mail-state]')){const value=button.dataset.mailState;button.textContent=labels[value]+(ready?'（'+scoped.filter(m=>taskMatch(m,value)).length+'）':'');button.setAttribute('aria-pressed',String(value===state));button.disabled=locked;}
  const queued=scoped.filter(m=>taskMatch(m,'queue')).length;
  const draftActions=!state||state==='draft';
  $('draft-tools').hidden=!draftActions;
  const reviewActions=state==='unknown'||state==='failed';
  const candidates=reviewActions?visible.filter(reviewable):[],candidateIds=new Set(candidates.map(m=>m.id));
  for(const id of reviewChosen)if(!candidateIds.has(id))reviewChosen.delete(id);
  $('bulk-review-tools').hidden=!reviewActions||!candidates.length;
  $('bulk-review-select').disabled=locked||!candidates.length||candidates.length>BULK_REVIEW_LIMIT;
  $('bulk-review-clear').disabled=locked||!reviewChosen.size;
  $('bulk-review-submit').disabled=locked||!reviewChosen.size;
  $('bulk-review-submit').textContent=state==='unknown'?'批量确认未发并退回草稿':'批量退回草稿';
  $('bulk-review-note').textContent=candidates.length>BULK_REVIEW_LIMIT?'每次最多 200 封，请缩小筛选范围或逐项勾选。':'';
  $('draft-select-page').closest('th').hidden=!draftActions&&!reviewActions;
  $('draft-queue-note').textContent=!ready?'':queued?'待发送队列已保存在系统，退出页面后继续执行；未提交的草稿仍需批量提交。':scoped.some(m=>m.status==='draft')?'草稿尚未提交。选择草稿并批量提交后，可在“待发送队列”查看安排。':'已发送及异常记录会持续保留，可通过上方入口查看。';
  const messageMap=new Map(messages.map(m=>[m.id,m]));for(const id of chosen)if(messageMap.get(id)?.status!=='draft')chosen.delete(id);
  const paging=pager.update(visible.length,page);page=paging.page;pageRows=visible.slice(paging.start,paging.end);$('history').replaceChildren();
  for(const m of pageRows){
   const tr=document.createElement('tr'),selectCell=td(''),check=document.createElement('input'),selection=reviewActions?reviewChosen:chosen;
   const canSelect=reviewActions?Boolean(reviewable(m)):m.status==='draft';
   check.type='checkbox';check.checked=selection.has(m.id);check.disabled=locked||!canSelect||(reviewActions&&reviewChosen.size>=BULK_REVIEW_LIMIT&&!check.checked);
   check.setAttribute('aria-label',(reviewActions?'选择待处理邮件 ':'选择草稿 ')+m.recipient);
   check.addEventListener('change',()=>{check.checked?selection.add(m.id):selection.delete(m.id);render();});
   selectCell.hidden=!draftActions&&!reviewActions;selectCell.append(check);
   const reply=td(''),select=document.createElement('select');for(const text of ['待回复','已回复','无需求','拒绝联系'])select.append(new Option(text,text));select.value=m.reply_status||'待回复';select.disabled=locked;select.addEventListener('change',async()=>{const old=m.reply_status;select.disabled=true;try{await ctx.setReply(m,select.value);}catch(e){select.value=old;$('notice').textContent=e.message;}finally{select.disabled=false;}});reply.append(select);
   const action=td('');if(m.status==='draft'&&ctx.editSaved)action.append(button('编辑草稿',()=>ctx.editSaved(m)));action.append(button(m.status==='draft'&&ctx.isConfigured()?'查看并发送':'查看',()=>ctx.openSaved(m)));if(m.status==='scheduled')action.append(button('取消安排',()=>ctx.cancel(m)));
   if(m.status==='unknown'){
    action.append(button('确认已发',()=>review(m,'confirmed_sent')),button('确认未发并退回草稿',()=>review(m,'confirmed_unsent')));
   }else if(m.status==='failed'&&(m.send_stage==='preparing'||m.error==='正文图片无法读取，请核对图片后重新建立草稿。')){
    action.append(button('退回草稿',()=>review(m,'prepare_failed')));
   }
   if(locked)for(const control of action.querySelectorAll('button'))control.disabled=true;
   const stages={preparing:'准备正文，尚未提交',submitting:'已进入 SMTP 提交阶段',accepted:'SMTP 已接受',reviewed_sent:'人工核实已发'};
   const details=[stages[m.send_stage],m.sender_address,m.error].filter(Boolean).join(' · ');
   const time=td(new Date(m.created_at).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'}));if(m.sent_at){const sent=document.createElement('small');sent.style.display='block';sent.textContent='发送 · '+chinaInput(m.sent_at).replace('T',' ');time.append(sent);}
   tr.append(selectCell,time,td(m.recipient),td(m.supplier_id?'供应商 · '+m.subject:m.subject),deliveryCell(m),td(m.scheduled_at?chinaInput(m.scheduled_at).replace('T',' '):'—'),td(details||'—'),reply,action);$('history').append(tr);
  }
  const selection=reviewActions?reviewChosen:chosen,selectable=pageRows.filter(m=>reviewActions?reviewable(m):m.status==='draft'),count=selectable.filter(m=>selection.has(m.id)).length;
  $('draft-select-page').setAttribute('aria-label',reviewActions?'选择本页可处理邮件':'选择当前页草稿');
  $('draft-select-page').checked=selectable.length>0&&count===selectable.length;$('draft-select-page').indeterminate=count>0&&count<selectable.length;$('draft-select-page').disabled=locked||!selectable.length||(reviewActions&&count!==selectable.length&&reviewChosen.size+selectable.length-count>BULK_REVIEW_LIMIT);
  $('draft-count').textContent=!ready?'':`筛选 ${visible.length} 封`+(reviewActions?` · 已选 ${reviewChosen.size} 封`:draftActions?` · 已选 ${chosen.size} 封`:'');
  $('draft-bulk-send').disabled=locked||!chosen.size||!draftActions;
  for(const id of ['draft-select-filtered','draft-clear','draft-group','draft-status','draft-search'])$(id).disabled=locked;
 }
 const dialog=document.createElement('dialog');dialog.id='draft-send-dialog';dialog.innerHTML='<div class="dialog-heading"><h2>批量发送草稿</h2><button id="draft-send-close" class="secondary" type="button">关闭</button></div><p id="draft-send-summary"></p><p id="draft-send-skipped"></p><div class="fields"><label>开始发送<select id="draft-send-mode"><option value="now">尽快开始（后台发送）</option><option value="scheduled">指定日期时间</option></select></label><label id="draft-send-date-label" hidden>发送时间（北京时间）<input id="draft-send-date" type="datetime-local"></label></div><p id="draft-send-rules"></p><div id="draft-send-previews"></div><p id="draft-send-error" role="alert"></p><footer><button id="draft-send-confirm">确认批量提交</button></footer><p class="footnote">提交完成后可关闭页面；已安排的邮件由后台发送，超过每日上限自动顺延。</p>';document.body.append(dialog);
 async function open(){
  if(busy||!ctx.isHistoryReady()||ctx.isHistoryLoading?.())return;
  const epoch=ctx.getEpoch(),selectedRows=ctx.getMessages().filter(m=>chosen.has(m.id));
  if(!selectedRows.length)return;
  busy=true;render();$('notice').textContent='正在核对所选草稿和邮箱…';
  try{previewInputs=await ctx.loadDraftInputs(selectedRows);}
  catch(e){$('notice').textContent=e.message;return;}
  finally{busy=false;render();}
  if(epoch!==ctx.getEpoch())return;
  if(!ctx.isConfigured()){$('notice').textContent='发件账号尚未配置，不能提交草稿。';return;}
  $('notice').textContent='';
  for(const id of ['draft-send-close','draft-send-mode','draft-send-date'])$(id).disabled=false;const {rows,contacts,companies}=previewInputs,plan=draftSendPlan(rows,contacts,companies);previewIds=plan.eligible.map(m=>m.id);
  $('draft-send-summary').textContent=`已选 ${rows.length} 封；可提交 ${plan.eligible.length} 封；跳过 ${plan.skipped.length} 封。`;
  const counts=new Map();for(const {reason} of plan.skipped)counts.set(reason,(counts.get(reason)||0)+1);$('draft-send-skipped').textContent=[...counts].map(([reason,n])=>reason+'：'+n+'封').join('； ');
  const rules=ctx.getRules();$('draft-send-mode').value=rules.send_mode;$('draft-send-date').value=rules.default_scheduled_at?chinaInput(rules.default_scheduled_at):'';toggleMode();
  $('draft-send-rules').textContent=`按每日上限 ${rules.daily_limit} 封执行，剩余邮件自动延至后续日期。`;
  $('draft-send-previews').replaceChildren();const samples=new Map();for(const m of plan.eligible){const key=m.subject+'\n'+m.body;if(!samples.has(key))samples.set(key,{row:m,count:0});samples.get(key).count++;}
  for(const {row,count} of [...samples.values()].slice(0,10)){const details=document.createElement('details'),summary=document.createElement('summary'),body=document.createElement('div');summary.textContent=row.subject+' · '+count+'封 · 示例收件人 '+row.recipient;const content=mailContent(row.body);if(content.html)body.innerHTML=content.html;else{body.className='draft-plain-body';body.textContent=content.text;}details.append(summary,body);$('draft-send-previews').append(details);hydrateLocalMailImages(details,{lazy:true});}
  if(samples.size>10){const p=document.createElement('p');p.textContent='其余文案可在发送记录中逐封查看。';$('draft-send-previews').append(p);}
  $('draft-send-error').textContent='';$('draft-send-confirm').disabled=!plan.eligible.length;dialog.showModal();
 }
 function toggleMode(){$('draft-send-date-label').hidden=$('draft-send-mode').value!=='scheduled';}
 $('draft-bulk-send').addEventListener('click',open);$('draft-send-mode').addEventListener('change',toggleMode);$('draft-send-close').onclick=()=>{if(!busy)dialog.close();};dialog.addEventListener('cancel',e=>{if(busy)e.preventDefault();});
 $('draft-send-confirm').addEventListener('click',async()=>{
  if(busy||!previewIds.length)return;const epoch=ctx.getEpoch(),mode=$('draft-send-mode').value;let date;
  try{date=mode==='scheduled'?scheduleISO($('draft-send-date').value):null;}catch(e){$('draft-send-error').textContent=e.message;return;}
  const currentStatus=new Map(ctx.getMessages().map(m=>[m.id,m.status]));const plan=draftSendPlan(previewInputs.rows.filter(m=>previewIds.includes(m.id)&&currentStatus.get(m.id)==='draft'),previewInputs.contacts,previewInputs.companies);if(!plan.eligible.length){$('draft-send-error').textContent='草稿或邮箱状态已变化，请重新选择。';return;}
  busy=true;for(const id of ['draft-send-confirm','draft-send-close','draft-send-mode','draft-send-date'])$(id).disabled=true;render();$('draft-send-summary').textContent=`正在将整批 ${plan.eligible.length} 封保存到后台，请稍候…`;let submitted=0;const errors=[];
  try{
   const size=1000;
   for(let i=0;i<plan.eligible.length;i+=size){
    if(epoch!==ctx.getEpoch())throw Error('账号或页面数据已变化，请刷新发送记录。');
    $('draft-send-summary').textContent=`正在提交整批 ${plan.eligible.length} 封到后台…`;
    const batch=plan.eligible.slice(i,i+size),result=await appRequest('/api/mail-batch',{method:'POST',body:JSON.stringify({ids:batch.map(m=>m.id),mode,...(date?{scheduled_at:date}:{})})});
    if(epoch!==ctx.getEpoch())throw Error('账号或页面数据已变化，请刷新发送记录。');
    const byId=new Map(batch.map(m=>[m.id,m]));
    if(!Array.isArray(result.results)||result.results.length!==batch.length)throw Error('提交结果不完整，请刷新发送记录核对。');
    for(const item of result.results){const m=byId.get(item.id);if(!m)throw Error('提交结果异常。');if(item.status==='scheduled'){m.status=item.status;m.scheduled_at=item.scheduled_at;chosen.delete(m.id);submitted++;}else errors.push(m.recipient+'：'+(item.error||'未提交'));}
    render();$('draft-send-summary').textContent=`已提交 ${submitted} 封 · 已处理 ${Math.min(i+size,plan.eligible.length)} / ${plan.eligible.length} 封`;
   }
   $('draft-send-error').textContent=errors.length?'未提交 '+errors.length+' 封，仍保留为草稿。'+errors.slice(0,3).join('； '):'';
   $('notice').textContent=`已安排后台发送 ${submitted} 封；未提交 ${errors.length} 封。`;
  }catch(e){if(epoch===ctx.getEpoch()){$('draft-send-error').textContent=e.message+' 已确认提交 '+submitted+' 封；请刷新后核对其余草稿再提交。';try{await ctx.reloadMessages();}catch{} }}
  finally{busy=false;if(epoch===ctx.getEpoch()){render();for(const id of ['draft-send-close','draft-send-mode','draft-send-date'])$(id).disabled=false;$('draft-send-confirm').disabled=true;}}
 });
 for(const button of document.querySelectorAll('[data-mail-state]'))button.addEventListener('click',()=>{$('draft-status').value=button.dataset.mailState;page=1;reviewChosen.clear();render();});
 for(const id of ['draft-group','draft-status','draft-search'])$(id).addEventListener(id==='draft-search'?'input':'change',()=>{page=1;reviewChosen.clear();render();});
 $('draft-select-page').onchange=e=>{const reviewing=['unknown','failed'].includes($('draft-status').value),selection=reviewing?reviewChosen:chosen;for(const m of pageRows.filter(m=>reviewing?reviewable(m):m.status==='draft')){if(!e.target.checked)selection.delete(m.id);else if(!reviewing||selection.size<BULK_REVIEW_LIMIT)selection.add(m.id);}render();};
 $('bulk-review-select').onclick=()=>{const candidates=visible.filter(reviewable);if(candidates.length<=BULK_REVIEW_LIMIT){reviewChosen.clear();for(const m of candidates)reviewChosen.add(m.id);}render();};
 $('bulk-review-clear').onclick=()=>{reviewChosen.clear();render();};
 $('bulk-review-submit').onclick=()=>bulkReview().catch(e=>{$('notice').textContent=e.message;});
 $('draft-select-filtered').onclick=()=>{for(const m of visible.filter(m=>m.status==='draft'))chosen.add(m.id);render();};$('draft-clear').onclick=()=>{chosen.clear();render();};
 $('logout').addEventListener('click',()=>{chosen.clear();reviewChosen.clear();previewIds=[];previewInputs=null;dialog.close();$('draft-send-previews').replaceChildren();for(const id of ['draft-send-summary','draft-send-skipped','draft-send-error'])$(id).textContent='';$('draft-send-date').value='';});
 return {render,resetPage(){page=1;},getSelectedContactIds(){return ctx.getMessages().filter(m=>chosen.has(m.id)).map(m=>m.contact_id);},getVisibleContactIds(){return visible.map(m=>m.contact_id);},clear(){chosen.clear();reviewChosen.clear();render();}};
}
