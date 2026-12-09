import {segmentLink} from './cost-quote-audit.js';
import {login,listSuppliers,cloudRequest,syncAuthShell} from './cloud.js';
import {estimateFcl,estimateFclVariants,estimateLcl,diagnoseFclMatches} from './cost-unified-model.js';
import {addPagerAfter} from './pagination.js';
import {classifyQuoteDestination,destinationChoices} from './cost-destination-options.js';
import {costCombinationAudit} from './cost-combination-audit.js';
import {combinationPriceColumns,combinationSegments} from './cost-combination-columns.js';
const $=id=>document.getElementById(id),esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let data={},suppliers=[],history=[],matches=[],selected=null,choices={},activeInput=null,busy=false,historyPage=1,pricedDestinations={lcl:[],fcl:[]};
const feeHeadings={'SOC租箱':'箱价（SOC）','国内拖车':'拖车','整柜铁路':'铁路运费','铁路拼箱':'铁路运费'};
const amount=n=>Number.isFinite(n)?n.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2}):'—';
const feeText=c=>!c.applicable?'不含':c.amount===null?'缺价':amount(c.amount);
const extrasText=n=>n===null?'<span title="没有单列计入的杂费；待核费用见状态或明细">—</span>':esc(amount(n));
const pager=addPagerAfter($('history'),'cost-history',n=>{historyPage=n;renderHistory();});
const supplier=id=>suppliers.find(s=>s.id===id)?.name||'供应商待确认';
$('date').value=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
async function all(table){const rows=[];for(let offset=0;;offset+=500){const batch=await cloudRequest(`${table}?select=*&order=created_at.desc,id.asc&limit=500&offset=${offset}`);rows.push(...batch);if(batch.length<500)return rows;}}
function read(){const out={};for(const id of ['transport','scope','origin','station','destination','date','box','equipment','pickupPlace','profitMode','webValidUntil'])out[id]=$(id).value.trim();for(const id of ['pieces','weight','volume','quantity','fx','profit','eurFx','webRange','webMinimum'])out[id]=$(id).value===''?null:Number($(id).value);for(const id of ['truck','rent','preview'])out[id]=$(id).checked;if($('pickupMode').value==='manual')out.pickupOverride={amount:$('pickupAmount').value===''?null:Number($('pickupAmount').value),currency:$('pickupCurrency').value,reason:$('pickupReason').value.trim()};if(out.equipment==='COC')out.rent=false;return out;}
function mode(){const fcl=$('transport').value==='fcl';document.querySelectorAll('[data-lcl]').forEach(el=>{el.hidden=fcl;el.querySelectorAll('input,select').forEach(control=>control.disabled=fcl);});document.querySelectorAll('[data-fcl]').forEach(el=>{el.hidden=!fcl;el.querySelectorAll('input,select').forEach(control=>control.disabled=!fcl);});$('rent').disabled=!fcl||$('equipment').value==='COC';$('pickup-place-wrap').hidden=!fcl;const origin=$('origin-field');origin.hidden=false;origin.querySelector('input').disabled=false;paintCostMode();}
let combinationIndex=null,combPage=1;
const combPageSize=12;
function resetCombinationAudit(){
 combinationIndex=null;combPage=1;
 $('cost-combinations-badge').textContent='';
 $('cost-combinations-pages').hidden=true;
 $('cost-combinations-list').replaceChildren();
 $('cost-combinations-summary').textContent='点击上方「查询并比价」，全部组合会在这里按表格列出。';
}
function renderCombinationAudit(){
 if(!activeInput)return;
 if(!combinationIndex)combinationIndex=costCombinationAudit({...activeInput,automaticFcl:true},data);
 const {total}=combinationIndex;
 const pages=Math.max(1,Math.ceil(total/combPageSize));
 combPage=Math.min(pages,Math.max(1,combPage));
 const start=(combPage-1)*combPageSize;
 $('cost-combinations-badge').textContent=total.toLocaleString()+' 组';
 $('cost-combinations-summary').textContent=total?`共 ${total.toLocaleString()} 组，本页第 ${start+1}–${Math.min(total,start+combPageSize)} 组。分项和汇总均为 USD。杂费单列，不重复计入箱价、拖车或铁路运费；“缺价”不按零计。`:'没有匹配的铁路费用组合。请核对线路、箱型、采购状态或在上方勾选待确认参考价。';
 $('cost-combinations-pages').hidden=pages<=1;
 $('cost-combinations-prev').disabled=combPage<=1;
 $('cost-combinations-next').disabled=combPage>=pages;
 $('cost-combinations-page').max=pages;$('cost-combinations-page').value=combPage;
 const columns=combinationSegments(activeInput.transport);
 const colCount=columns.length+12;
 if(!total){$('cost-combinations-list').replaceChildren();return;}
 const body=combinationIndex.page(start,combPageSize).map((item,n)=>{
  const index=start+n+1;
  const split=combinationPriceColumns(item,activeInput.transport);
  const est=item.estimate,r=est?.result;
  const rail=item.sources.find(([segment])=>['整柜铁路','铁路拼箱'].includes(segment))?.[1];
  const noteOf=src=>String(src?.quote?.notes||src?.inputs?.notes||'').trim();
  const railSupplier=rail?supplier(rail.supplier_id||rail.inputs?.external?.[rail.inputs?.selected]?.supplierId):'—';
  const service=activeInput.transport==='fcl'
   ?[rail?.quote?.container||activeInput.box,rail?.quote?.equipment||activeInput.equipment].filter(Boolean).join(' / ')
   :activeInput.scope==='station'?'拼箱 · 站到站':'拼箱 · 始发地起算';
  const places=[activeInput.origin||rail?.origin||activeInput.station,rail?.origin||est?.inputs?.station||activeInput.station,rail?.destination||activeInput.destination];
  const rows=item.sources.map(([segment,src])=>{
   const q=src?.quote||src?.inputs?.railUnitCost||{};
   const d=item.dates.find(x=>x.label===segment);
   const basis=(q.price??q.unit);
   const basisText=(basis!==null&&basis!==undefined&&basis!==''&&Number.isFinite(Number(basis)))?((q.currency||'币种待定')+' '+basis+(q.price!==undefined?' / '+(q.unit||'待补单位'):' / 计费方')):'金额或规则待核对';
   const special=!src&&segment==='国内提货'&&activeInput.pickupOverride?activeInput.pickupOverride:null;
   return '<tr><td>'+esc(segment)+'</td><td>'+esc(src?supplier(src.supplier_id||src.inputs?.external?.[src.inputs?.selected]?.supplierId):special?'本次手工提货费':'未匹配')+(src?' <small>版本 '+esc(src.id)+'</small>':'')+(noteOf(src)?'<small class="cost-detail-note">'+esc(noteOf(src))+'</small>':'')+'</td><td>'+esc(special?special.currency+' '+special.amount:basisText)+'</td><td>'+esc(d?[d.from||'起期待补',d.until||'止期待补',d.status].join(' · '):'—')+'</td><td><a href="'+segmentLink(segment,activeInput.transport)+'">价格库</a></td></tr>';
  }).join('');
  const details=(r?.lines||[]).map(l=>'<li>'+esc(l.name)+' · '+esc(l.basis)+' · USD '+esc(Number(l.value).toFixed(2))+'</li>').join('');
  const values=columns.map(label=>{
   const c=split.columns[label];
   const name=c.supplier&&c.supplier!==rail?supplier(c.supplier.supplier_id||c.supplier.inputs?.external?.[c.supplier.inputs?.selected]?.supplierId):
    label==='国内提货'&&activeInput.pickupOverride?'手工提货费':'';
   return '<td class="cost-combo-num">'+esc(feeText(c))+(name?'<small>'+esc(name)+'</small>':'')+'</td>';
  }).join('');
  const validity=item.from&&item.until&&item.from>item.until?'无重叠':item.from||item.until?esc(item.until||'止期待补')+'<small>起 '+esc(item.from||'待补')+'</small>':'待补';
  const firstIssue=item.issues[0]||'';
  const remark=noteOf(rail)||firstIssue;
  const locationCells=places.map(place=>'<td class="cost-grid-place">'+esc(place||'—')+'</td>').join('');
  return '<tr class="cost-combination-row"><th scope="row">'+index+'</th>'+locationCells+
   '<td class="cost-grid-service"><span>'+esc(service||'—')+'</span></td><td class="cost-grid-supplier">'+esc(railSupplier)+'</td>'+values+
   '<td class="cost-combo-num">'+extrasText(split.extras)+'</td><td class="cost-combo-num"><strong>'+esc(amount(split.cost))+'</strong>'+(split.cost!==null&&!item.complete?'<small>仅已知小计</small>':'')+(split.roundingCents?'<small title="小计按原始精度汇总，分项显示到小数点后两位">舍入差 '+esc((split.roundingCents/100).toFixed(2))+'</small>':'')+'</td>'+
   '<td class="cost-combo-num">'+esc(amount(split.estimatedSale))+'</td><td class="cost-grid-validity">'+validity+'</td>'+
   '<td class="cost-grid-remarks"><span class="audit-pill audit-pill-'+(item.complete?'ok':'review')+'">'+(item.complete?'费用完整':'待核 / 缺价')+'</span>'+(remark?'<small title="'+esc(remark)+'">'+esc(remark)+'</small>':'')+'</td>'+
   '<td><button type="button" class="secondary" aria-expanded="false" aria-controls="cost-combo-detail-'+index+'" data-combo-detail="'+index+'">明细</button></td></tr>'+
   '<tr id="cost-combo-detail-'+index+'" class="cost-combo-detail" hidden><td colspan="'+colCount+'">'+
   (item.issues.length?'<p class="pending">'+esc(item.issues.join('；'))+'</p>':'')+
   (rows?'<table><thead><tr><th>费用段</th><th>供应商 / 采购版本</th><th>原始采购价</th><th>有效期 / 状态</th><th>查看</th></tr></thead><tbody>'+rows+'</tbody></table>':'')+
   (details?'<ul>'+details+'</ul>':'')+'</td></tr>';
 }).join('');
 $('cost-combinations-list').innerHTML='<div class="cost-combination-scroll" role="region" aria-label="全部价格组合（可横向滚动）" tabindex="0">'+
  '<table class="cost-combination-grid" aria-label="全部价格组合（金额 USD）"><thead><tr><th scope="col">序号</th><th scope="col">始发地</th><th scope="col">起运站</th><th scope="col">目的站</th><th scope="col">箱型 / 服务</th><th scope="col">铁路供应商</th>'+
  columns.map(label=>'<th scope="col">'+esc(feeHeadings[label]||label)+'</th>').join('')+
  '<th scope="col">杂费</th><th scope="col">成本 / 小计</th><th scope="col">预计卖价</th><th scope="col">到期日 / 有效期</th><th scope="col">状态 / 备注</th><th scope="col">查看</th></tr></thead><tbody>'+body+'</tbody></table></div>';
}
$('cost-combinations-list').onclick=e=>{
 const b=e.target.closest('button[data-combo-detail]');if(!b)return;
 const detail=$('cost-combo-detail-'+b.dataset.comboDetail);
 if(!detail)return;
 detail.hidden=!detail.hidden;
 b.setAttribute('aria-expanded',String(!detail.hidden));b.textContent=detail.hidden?'明细':'收起';
};
$('cost-combinations-prev').onclick=()=>{combPage--;renderCombinationAudit();};
$('cost-combinations-next').onclick=()=>{combPage++;renderCombinationAudit();};
$('cost-combinations-page').onchange=e=>{combPage=Math.floor(Number(e.target.value)||1);renderCombinationAudit();};
function invalidate(){
 resetCombinationAudit();
 $('cost-selection').hidden=true;
 $('match-diagnostics').hidden=true;$('match-diagnostics').textContent='';
 selected=null;activeInput=null;choices={};
 $('result').replaceChildren();$('save').disabled=true;$('publish').disabled=true;
 $('segments').replaceChildren();$('alternatives').hidden=true;
}
function paintCostMode(){
 document.querySelectorAll('[data-cost-mode]').forEach(button=>{
  const active=button.dataset.costMode===$('transport').value;
  button.setAttribute('aria-pressed',String(active));
  button.classList.toggle('active',active);
 });
}
function renderDestinationGroups(){
 const kind=$('transport').value;
 const query=$('destination').value.trim().toLocaleLowerCase();
 const names=destinationChoices(pricedDestinations[kind]||[],kind);
 const filtered=names.filter(name=>{
  const {region,country}=classifyQuoteDestination(name);
  return !query||[name,region,country].some(v=>v.toLocaleLowerCase().includes(query));
 });
 const grouped=new Map();
 for(const name of filtered){
  const {region,country}=classifyQuoteDestination(name);
  if(!grouped.has(region))grouped.set(region,new Map());
  if(!grouped.get(region).has(country))grouped.get(region).set(country,[]);
  grouped.get(region).get(country).push(name);
 }
 const html=[...grouped.entries()].map(([region,countries])=>
  `<section class="cost-destination-region"><h4>${esc(region)}</h4>${[...countries.entries()].map(([country,stations])=>
   `<div class="cost-destination-country"><div class="cost-destination-country-name">${esc(country)}</div><div class="cost-destination-stations">${stations.map(name=>
    `<button type="button" class="cost-destination-option" data-choose-destination="${esc(name)}">${esc(name)}</button>`).join('')}</div></div>`
  ).join('')}</section>`
 ).join('');
 $('cost-destination-groups').innerHTML=html||'<p class="cost-destination-empty">没有匹配的已有启用价的站点，可直接输入其他目的地进行核算。</p>';
 $('cost-destination-help').textContent=`当前${kind==='fcl'?'整柜':'拼箱'}有 ${names.length} 个已录价目的站 · ${query?'筛选匹配 '+filtered.length+' 个 · ':''}支持输入区域/国家/站点搜索，或直接填写其他目的地。`;
}
function toggleDestinationPanel(open){
 const panel=$('cost-destination-panel');
 panel.hidden=!open;
 $('destination').setAttribute('aria-expanded',String(open));
 $('cost-destination-toggle').setAttribute('aria-expanded',String(open));
 $('cost-destination-toggle').setAttribute('aria-label',open?'收起目的站选择':'展开目的站选择');
 if(open)renderDestinationGroups();
}
function setCostMode(kind){
 if(kind===$('transport').value)return;
 $('transport').value=kind;$('destination').value='';
 mode();paintCostMode();toggleDestinationPanel(false);renderDestinationGroups();invalidate();
}
document.querySelectorAll('[data-cost-mode]').forEach(b=>b.addEventListener('click',()=>setCostMode(b.dataset.costMode)));
$('cost-destination-toggle').addEventListener('click',()=>{
 const open=$('cost-destination-panel').hidden;
 toggleDestinationPanel(open);
 if(open)$('destination').focus();
});
$('destination').addEventListener('focus',()=>toggleDestinationPanel(true));
$('destination').addEventListener('input',()=>toggleDestinationPanel(true));
$('destination').addEventListener('keydown',e=>{
 if(e.key==='Escape')toggleDestinationPanel(false);
 if(e.key==='ArrowDown'&&!$('cost-destination-panel').hidden){
  const first=$('cost-destination-groups').querySelector('button');
  if(first){e.preventDefault();first.focus();}
 }
});
$('cost-destination-groups').addEventListener('click',e=>{
 const option=e.target.closest('[data-choose-destination]');
 if(!option)return;
 $('destination').value=option.dataset.chooseDestination;
 toggleDestinationPanel(false);invalidate();
 $('destination').dispatchEvent(new Event('change',{bubbles:true}));
});
$('cost-destination-groups').addEventListener('keydown',e=>{
 if(e.key==='Escape'){toggleDestinationPanel(false);$('destination').focus();}
 if(e.key==='ArrowDown'||e.key==='ArrowUp'){
  const list=[...$('cost-destination-groups').querySelectorAll('button')],index=list.indexOf(document.activeElement);
  if(index>=0){e.preventDefault();list[(index+(e.key==='ArrowDown'?1:-1)+list.length)%list.length].focus();}
 }
});
document.addEventListener('pointerdown',e=>{
 if(!e.target.closest('.cost-destination-field'))toggleDestinationPanel(false);
});
async function loadDestinationChoices(){
 async function fetchStations(table){
  const result=[];
  for(let offset=0;;offset+=500){
   const batch=await cloudRequest(`${table}?select=id,destination,status,supersedes_id&order=created_at.desc,id.asc&limit=500&offset=${offset}`);
   result.push(...batch);
   if(batch.length<500)return result;
  }
 }
 const [fcl,lcl]=await Promise.all([fetchStations('freight_fcl_rail_rates'),fetchStations('freight_rail_plans')]);
 pricedDestinations={fcl,lcl};
 renderDestinationGroups();
}

$('goods').addEventListener('input',()=>{mode();invalidate();});$('goods').addEventListener('change',()=>{mode();invalidate();});mode();
const tables={domestic:'freight_domestic_rates',plans:'freight_rail_plans',fcl:'freight_fcl_rail_rates',trucks:'freight_trucking_rates',rentals:'freight_container_rental_rates'};
async function loadData(input){const keys=input.transport==='fcl'?['fcl','trucks','rentals']:['domestic','plans'];const results=await Promise.all(keys.map(async k=>[k,await all(tables[k])]));data=Object.fromEntries(results);}
function segments(){if(selected?.inputs.transport==='lcl'&&selected.inputs.scope!=='station'){const rows=[...new Map((selected.inputs.pickupChoices||[]).map(c=>[c.id,c])).values()];$('segments').innerHTML=`<label>提货价 / 共享模板<select data-pickup><option value="">自动匹配</option>${rows.map(c=>`<option value="${c.id}" ${selected.inputs.pickupQuote?.quoteId===c.id?'selected':''}>${esc(c.quote.templateName||supplier(c.quote.supplier_id))} · ${c.complete?'适用':'待核对'}</option>`).join('')}</select></label>`;return;}if(!selected?.available||matches.length>1){$('segments').innerHTML='';return;}
 const labels={truck:'国内拖车报价',rail:'整箱铁路报价',rent:'SOC租箱报价'};
 $('segments').innerHTML=Object.entries(selected.available).filter(([key])=>key==='rail'||key==='truck'&&activeInput.truck||key==='rent'&&activeInput.rent&&activeInput.equipment==='SOC').map(([key,rows])=>`<label>${labels[key]}<select data-segment="${key}"><option value="" ${!rows.length?'selected':''}>${rows.length?'自动选择首条适用报价':'未匹配适用报价'}</option>${rows.map(r=>`<option value="${r.id}" ${selected.inputs.sources[key]?.id===r.id?'selected':''}>${esc(supplier(r.supplier_id))} · ${esc(r.quote.currency||'币种待定')} ${esc(r.quote.price??'待定')} / ${esc(r.quote.unit||'单位待定')} · ${esc(r.quote.container)}${r.status!=='confirmed'?' · 待确认':''}</option>`).join('')}</select></label>`).join('');
}
function show(){
 if(selected?.inputs.transport==='fcl'){
  const d=diagnoseFclMatches(selected.inputs,data);
  const pending=selected.result?.pending||[];
  const diagnostics=[...d.reasons];
  if(pending.some(x=>x.includes('国内拖车：未匹配')))diagnostics.push('国内拖车没有匹配：请核对提空箱地、装箱地、起运站以及箱型');
  if(pending.some(x=>x.includes('租箱基础费（不含超期）：未匹配')))diagnostics.push('租箱价格未匹配：请核对箱型、提还箱地及有效期；或取消不需要的租箱费');
  const box=$('match-diagnostics');
  box.hidden=diagnostics.length===0;
  box.innerHTML=diagnostics.length?'<strong>匹配提示</strong><ul>'+[...new Set(diagnostics)].map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul>':'';
 }else{$('match-diagnostics').hidden=true;$('match-diagnostics').textContent='';}
 $('cost-selection').hidden=!selected;
 $('save').disabled=!selected;
 $('publish').disabled=!selected?.result?.complete;
 if(!selected){$('result').replaceChildren();return;}
 const r=selected.result,i=selected.inputs;
 const sources=i.sources?Object.values(i.sources):[i.pickupQuote,i.linehaulQuote].filter(Boolean);
 const costDates=sources.map(x=>x.quote?.validUntil||x.quote?.valid_until||x.valid_until||x.validUntil).filter(x=>/^\d{4}-\d{2}-\d{2}$/.test(String(x||''))).sort();
 const usableExpiry=costDates.find(x=>x>=i.date);
 if(usableExpiry&&(!i.webValidUntil||i.webValidUntil>usableExpiry))i.webValidUntil=usableExpiry;
 const qty=i.transport==='lcl'?r.railQty:i.quantity,mid=r.complete&&qty>0?r.price/qty:null,range=i.webRange??5;
 selected.websitePrice=mid===null?null:{quantity:qty,unit:i.transport==='lcl'?'billable_cbm':'container',mid,low:mid*(1-range/100),high:mid*(1+range/100)};
 $('publish').disabled=mid===null;
 const issues=(r.pending||[]).filter(Boolean);
 const status=issues.length?'<span class="pending">'+esc(issues.join('；'))+'</span>':'';
 if(selected.snapshotId&&!activeInput){
  const feeLines=(r.lines||[]).map(l=>'<li>'+esc(l.name)+'：USD '+esc(amount(l.value))+' · '+esc(l.basis)+'</li>').join('');
  $('result').innerHTML='<strong>历史快照 · '+esc(selected.label)+'</strong>　USD '+esc(amount(r.cost))+status+
   (feeLines?'<details><summary>查看快照费用</summary><ul>'+feeLines+'</ul></details>':'');
 }else{
  $('result').innerHTML=($('alternatives').hidden?'<span>当前方案：'+esc(selected.label)+'</span>':'')+status;
 }
}
$('segments').onchange=e=>{if(e.target.hasAttribute('data-pickup')){activeInput.pickupQuoteId=e.target.value;delete activeInput.pickupOverride;const previous=selected.id;combinationIndex=null;matches=estimateLcl(activeInput,data);selected=matches.find(m=>m.id===previous)||matches[0];segments();show();renderCombinationAudit();return;}const key=e.target.dataset.segment;if(!key||!activeInput)return;choices[key]=e.target.value;selected=estimateFcl(activeInput,data,choices);segments();show();};
$('goods').onsubmit=async e=>{e.preventDefault();if(busy)return;busy=true;$('compute').disabled=true;const input=read(),fingerprint=JSON.stringify(input);invalidate();try{$('notice').textContent='正在读取最新采购价格…';await loadData(input);if(JSON.stringify(read())!==fingerprint){$('notice').textContent='输入已变化，请重新核算。';return;}activeInput=input;
 if(input.transport==='fcl'){matches=estimateFclVariants(input,data,{limit:35});selected=matches[0]||null;if(!selected&&input.station?.trim()){selected=estimateFcl(input,data,choices);matches=[selected];}}else{matches=estimateLcl(input,data);selected=matches[0]||null;}for(const item of [selected,...matches].filter(Boolean))Object.assign(item.inputs,{webRange:input.webRange,webMinimum:input.webMinimum,webValidUntil:input.webValidUntil});
 $('options').innerHTML=matches.map((m,i)=>`<option value="${i}">${esc(m.label)} · USD ${m.result.cost.toFixed(2)}${m.result.complete?'':' · 参考'}</option>`).join('');$('alternatives').hidden=matches.length<2;segments();show();renderCombinationAudit();$('notice').textContent='已按路线及规格匹配采购价格；有效期展示在报价结果下方，不作为匹配限制。';
 }catch(error){selected=null;$('segments').innerHTML='';$('result').textContent=error.message;$('save').disabled=true;$('notice').textContent='测算未完成：'+error.message;}finally{busy=false;$('compute').disabled=false;}};
$('options').onchange=()=>{selected=matches[Number($('options').value)]||matches[0];segments();show();};
function renderHistory(){const p=pager.update(history.length,historyPage);historyPage=p.page;$('history').innerHTML=history.slice(p.start,p.end).map((h,j)=>`<button class="secondary" data-history="${p.start+j}">${esc(h.route)} · ${esc(new Date(h.created_at).toLocaleString())}</button>`).join('')||'暂无历史测算';}
async function loadHistory(){history=await all('freight_cost_snapshots');renderHistory();}
$('history').onclick=e=>{if(e.target.dataset.history===undefined)return;const h=history[Number(e.target.dataset.history)];invalidate();selected={id:'history',label:h.route,inputs:structuredClone(h.inputs),result:structuredClone(h.result),snapshotId:h.id};const s=selected.inputs;for(const id of ['transport','scope','origin','station','destination','date','box','equipment','pickupPlace','pieces','weight','volume','quantity','fx','eurFx','profitMode','profit','webRange','webMinimum','webValidUntil'])if(s[id]!==undefined)$(id).value=s[id]??'';if(!s.transport)$('transport').value='lcl';for(const id of ['truck','rent','preview'])if(s[id]!==undefined)$(id).checked=s[id];mode();$('notice').textContent='显示历史快照；重新核算将获取当前采购价。';show();$('cost-selection').scrollIntoView({block:'nearest'});};
async function saveSnapshot(){if(selected.snapshotId)return selected.snapshotId;const snapshot=structuredClone(selected),saved=await cloudRequest('freight_cost_snapshots',{method:'POST',headers:{Prefer:'return=representation'},body:JSON.stringify({route:snapshot.inputs.route,inputs:snapshot.inputs,result:snapshot.result})});if(saved.length!==1)throw Error('保存数量异常');selected.snapshotId=saved[0].id;await loadHistory();return selected.snapshotId;}
$('save').onclick=async()=>{if(!selected)return;$('save').disabled=true;try{await saveSnapshot();$('notice').textContent='已保存输入、采购版本及本次测算快照。';}catch(error){$('notice').textContent=error.message;}finally{$('save').disabled=!selected;}};
$('publish').onclick=()=>{if(!selected?.result.complete||$('publish').disabled)return;const i=selected.inputs;document.dispatchEvent(new CustomEvent('cost-sale-source',{detail:{transport:i.transport,origin:i.station||i.origin,destination:i.destination}}));};
async function start(){if(!syncAuthShell())return;try{suppliers=await listSuppliers();await Promise.all([loadHistory(),loadDestinationChoices().catch(error=>{$('cost-destination-help').textContent='站点列表暂不可用，可直接输入目的站。';})]);$('notice').textContent='价格在点击核算时读取；站点列表按已启用采购价筛选。';}catch(error){$('notice').textContent=error.message;}}
$('login-form').onsubmit=async e=>{e.preventDefault();try{const f=new FormData(e.target);await login(f.get('email'),f.get('password'));e.target.reset();await start();}catch(error){$('notice').textContent=error.message;}};start();
