import {segmentLink} from './cost-quote-audit.js';
import {login,listSuppliers,cloudRequest,syncAuthShell} from './cloud.js';
import {estimateFcl,estimateFclVariants,estimateLcl,diagnoseFclMatches} from './cost-unified-model.js';
import {buildDestinationMenu,destinationChoices} from './cost-destination-options.js';
import {costCombinationAudit} from './cost-combination-audit.js';
import {combinationPriceColumns,combinationSegments} from './cost-combination-columns.js';
import {combinationRail,indexCombinationView} from './cost-combination-view.js';
const $=id=>document.getElementById(id),esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let data={},suppliers=[],matches=[],selected=null,choices={},activeInput=null,busy=false,pricedDestinations={lcl:[],fcl:[]};
const feeHeadings={'SOC租箱':'箱价（SOC）','国内拖车':'拖车','整柜铁路':'铁路运费','铁路拼箱':'铁路运费'};
const amount=n=>Number.isFinite(n)?n.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2}):'—';
const feeText=c=>!c.applicable?'不含':c.amount===null?'缺价':amount(c.amount);
const extrasText=n=>n===null?'<span title="没有单列计入的杂费；待核费用见状态或明细">—</span>':esc(amount(n));
const supplier=id=>suppliers.find(s=>s.id===id)?.name||'供应商待确认';
$('date').value=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
async function all(table){const rows=[];for(let offset=0;;offset+=500){const batch=await cloudRequest(`${table}?select=*&order=created_at.desc,id.asc&limit=500&offset=${offset}`);rows.push(...batch);if(batch.length<500)return rows;}}
function read(){const out={};for(const id of ['transport','scope','origin','station','destination','date','box','equipment','pickupPlace','profitMode'])out[id]=$(id).value.trim();for(const id of ['pieces','weight','volume','quantity','fx','profit','eurFx'])out[id]=$(id).value===''?null:Number($(id).value);for(const id of ['truck','rent','preview'])out[id]=$(id).checked;if($('pickupMode').value==='manual')out.pickupOverride={amount:$('pickupAmount').value===''?null:Number($('pickupAmount').value),currency:$('pickupCurrency').value,reason:$('pickupReason').value.trim()};if(out.equipment==='COC')out.rent=false;return out;}
function mode(){const fcl=$('transport').value==='fcl';document.querySelectorAll('[data-lcl]').forEach(el=>{el.hidden=fcl;el.querySelectorAll('input,select').forEach(control=>control.disabled=fcl);});document.querySelectorAll('[data-fcl]').forEach(el=>{el.hidden=!fcl;el.querySelectorAll('input,select').forEach(control=>control.disabled=!fcl);});$('rent').disabled=!fcl||$('equipment').value==='COC';$('pickup-place-wrap').hidden=!fcl;const origin=$('origin-field');origin.hidden=false;origin.querySelector('input').disabled=false;paintCostMode();}
let combinationIndex=null,combPage=1,combOrder=null,combRun=0,combSort={},combWorking=false;
const combFilters=$('cost-grid-filters');
function clearCombinationView(){
 combRun++;combPage=1;combOrder=null;combSort={};combWorking=false;
 combFilters.reset();$('cost-grid-progress').textContent='';
 $('cost-combinations-list').removeAttribute('aria-busy');
}
async function applyCombinationView(focusKey){
 if(!combinationIndex?.total)return;
 const run=++combRun, filters={query:$('cost-grid-search').value,equipment:$('cost-grid-equipment').value,status:$('cost-grid-status').value,...combSort};
 if(!filters.query.trim()&&!filters.equipment&&!filters.status&&!filters.key)combOrder=null;
 else{
  combWorking=true;
  $('cost-combinations-list').setAttribute('aria-busy','true');
  $('cost-combinations-prev').disabled=$('cost-combinations-next').disabled=true;
  $('cost-combinations-page').disabled=true;
  const size=combinationIndex.total;
  $('cost-grid-progress').textContent='正在处理全部 '+size.toLocaleString()+' 组…';
  await new Promise(resolve=>setTimeout(resolve,0));
  if(run!==combRun)return;
  const order=await indexCombinationView(combinationIndex,filters,activeInput,supplier,{
   cancelled:()=>run!==combRun,
   progress:n=>{$('cost-grid-progress').textContent='正在处理 '+n.toLocaleString()+' / '+size.toLocaleString()+' 组…';}
  });
  if(run!==combRun||!order)return;
  combOrder=order;
 }
 combPage=1;combWorking=false;$('cost-grid-progress').textContent='';
 $('cost-combinations-list').removeAttribute('aria-busy');
 renderCombinationAudit(focusKey);
}
combFilters.onsubmit=e=>{e.preventDefault();void applyCombinationView();};
for(const id of ['cost-grid-status','cost-grid-equipment'])$(id).onchange=()=>void applyCombinationView();
$('cost-grid-reset').onclick=()=>{clearCombinationView();renderCombinationAudit();};
function comboSortHead(label,key){
 const direction=combSort.key===key?combSort.direction:'none';
 return '<th scope="col"'+(direction!=='none'?' aria-sort="'+direction+'"':'')+'><button type="button" data-combo-sort="'+esc(key)+'">'+esc(label)+' <span aria-hidden="true">'+({ascending:'↑',descending:'↓',none:'↕'}[direction])+'</span></button></th>';
}
const combPageSize=12;
function resetCombinationAudit(){
 combinationIndex=null;clearCombinationView();combFilters.hidden=true;
 $('cost-combinations-badge').textContent='';
 $('cost-combinations-pages').hidden=true;
 $('cost-combinations-list').replaceChildren();
 $('cost-combinations-summary').textContent='查询后显示全部匹配组合。';
}
function renderCombinationAudit(focusKey){
 if(!activeInput)return;
 if(!combinationIndex)combinationIndex=costCombinationAudit({...activeInput,automaticFcl:true},data);
 const allCount=combinationIndex.total,total=combOrder?.length??allCount;
 combFilters.hidden=!allCount;
 $('cost-grid-equipment-wrap').hidden=activeInput.transport!=='fcl';
 $('cost-combinations-page').disabled=combWorking;
 const scrollLeft=$('cost-combinations-list').firstElementChild?.scrollLeft||0;
 const pages=Math.max(1,Math.ceil(total/combPageSize));
 combPage=Math.min(pages,Math.max(1,combPage));
 const start=(combPage-1)*combPageSize;
 $('cost-combinations-badge').textContent=total.toLocaleString()+' 组';
 $('cost-combinations-summary').textContent=total?`${total===allCount?'共 '+total.toLocaleString():'筛出 '+total.toLocaleString()+' / '+allCount.toLocaleString()} 组，本页第 ${start+1}–${Math.min(total,start+combPageSize)} 组。分项和汇总均为 USD。杂费单列，不重复计入箱价、拖车或铁路运费；“缺价”不按零计。`:allCount?'没有符合表格筛选条件的组合，可调整或重置筛选。':'没有匹配的铁路费用组合。请核对线路、箱型、采购状态或在上方勾选待确认参考价。';
 $('cost-combinations-pages').hidden=pages<=1;
 $('cost-combinations-prev').disabled=combPage<=1;
 $('cost-combinations-next').disabled=combPage>=pages;
 $('cost-combinations-page').max=pages;$('cost-combinations-page').value=combPage;
 const columns=combinationSegments(activeInput.transport);
 const colCount=columns.length+12;
 if(!total){$('cost-combinations-list').replaceChildren();return;}
 const pageItems=combOrder?combOrder.slice(start,start+combPageSize).flatMap(i=>combinationIndex.page(i,1)):combinationIndex.page(start,combPageSize);
 const body=pageItems.map((item,n)=>{
  const index=start+n+1;
  const split=combinationPriceColumns(item,activeInput.transport);
  const est=item.estimate,r=est?.result;
  const rail=combinationRail(item);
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
   return '<td class="cost-combo-num">'+esc(feeText(c))+(name?'<small class="cost-grid-truncated" title="'+esc(name)+'">'+esc(name)+'</small>':'')+'</td>';
  }).join('');
  const validity=item.from&&item.until&&item.from>item.until?'无重叠':item.from||item.until?esc(item.until||'止期待补')+'<small>起 '+esc(item.from||'待补')+'</small>':'待补';
  const firstIssue=item.issues[0]||'';
  const remark=noteOf(rail)||firstIssue;
  const locationCells=places.map(place=>'<td class="cost-grid-place">'+esc(place||'—')+'</td>').join('');
  return '<tr class="cost-combination-row"><th scope="row">'+index+'</th>'+locationCells+
   '<td class="cost-grid-service"><span>'+esc(service||'—')+'</span></td><td class="cost-grid-supplier"><span class="cost-grid-truncated" title="'+esc(railSupplier)+'">'+esc(railSupplier)+'</span></td>'+values+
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
  '<table class="cost-combination-grid" aria-label="全部价格组合（金额 USD）"><colgroup><col class="grid-index"><col class="grid-place"><col class="grid-place"><col class="grid-place"><col class="grid-service"><col class="grid-supplier">'+columns.map(()=>'<col class="grid-fee">').join('')+'<col class="grid-fee"><col class="grid-total"><col class="grid-total"><col class="grid-date"><col class="grid-note"><col class="grid-detail"></colgroup>'+
  '<thead><tr><th scope="col">序</th><th scope="col">始发地</th>'+comboSortHead('起运站','station')+'<th scope="col">目的站</th><th scope="col">箱型 / 服务</th>'+comboSortHead('铁路供应商','supplier')+
  columns.map(label=>comboSortHead(feeHeadings[label]||label,'fee:'+label)).join('')+
  comboSortHead('杂费','extras')+comboSortHead('成本 / 小计','cost')+comboSortHead('预计卖价','estimatedSale')+comboSortHead('到期日','expiry')+'<th scope="col">状态 / 备注</th><th scope="col">查看</th></tr></thead><tbody>'+body+'</tbody></table></div>';
 $('cost-combinations-list').firstElementChild.scrollLeft=scrollLeft;
 if(focusKey)[...$('cost-combinations-list').querySelectorAll('[data-combo-sort]')].find(b=>b.dataset.comboSort===focusKey)?.focus({preventScroll:true});
}
$('cost-combinations-list').onclick=e=>{
 const sort=e.target.closest('button[data-combo-sort]');
 if(sort){const key=sort.dataset.comboSort;combSort={key,direction:combSort.key===key&&combSort.direction==='ascending'?'descending':'ascending'};void applyCombinationView(key);return;}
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
 $('result').replaceChildren();
 $('segments').replaceChildren();$('alternatives').hidden=true;
}
function paintCostMode(){
 document.querySelectorAll('[data-cost-mode]').forEach(button=>{
  const active=button.dataset.costMode===$('transport').value;
  button.setAttribute('aria-pressed',String(active));
  button.classList.toggle('active',active);
 });
}
let pickedDestination='',suppressDestinationFocus=false;
function renderDestinationGroups(){
 const kind=$('transport').value;
 const value=$('destination').value.trim(),query=value===pickedDestination?'':value;
 const names=destinationChoices(pricedDestinations[kind]||[],kind);
 const {common,regions,matched}=buildDestinationMenu(names,query);
 const buttons=stations=>stations.map(name=>`<button type="button" class="cost-destination-option${name===pickedDestination?' is-picked':''}" data-choose-destination="${esc(name)}">${esc(name)}</button>`).join('');
 const pinned=common.length?`<section class="cost-destination-region cost-destination-common"><h4>常用站点</h4><div class="cost-destination-stations">${buttons(common)}</div></section>`:'';
 const html=regions.map(([region,countries])=>
  `<section class="cost-destination-region"><h4>${esc(region)}</h4>${countries.map(([country,stations])=>
   `<div class="cost-destination-country"><div class="cost-destination-country-name">${esc(country)}</div><div class="cost-destination-stations">${buttons(stations)}</div></div>`
  ).join('')}</section>`
 ).join('');
 $('cost-destination-groups').innerHTML=pinned+html||'<p class="cost-destination-empty">未找到已录价站点，仍可直接输入目的站。</p>';
 $('cost-destination-help').textContent=query?'匹配 '+matched+' 个':'已录价 '+names.length+' 站';
 $('cost-destination-panel').scrollTop=0;
}
function positionDestinationPanel(){
 const panel=$('cost-destination-panel');
 if(panel.hidden)return;
 const r=panel.parentElement.getBoundingClientRect();
 if(r.bottom<=0||r.top>=window.innerHeight){toggleDestinationPanel(false);return;}
 const below=window.innerHeight-r.bottom-10,above=r.top-10;
 const up=below<236&&above>below;
 panel.dataset.opensUp=String(up);
 panel.style.setProperty('--cost-picker-height',Math.max(0,Math.floor(Math.min(up?above:below,340)))+'px');
}
function toggleDestinationPanel(open){
 const panel=$('cost-destination-panel');
 panel.hidden=!open;
 $('destination').setAttribute('aria-expanded',String(open));
 $('cost-destination-toggle').setAttribute('aria-expanded',String(open));
 $('cost-destination-toggle').setAttribute('aria-label',open?'收起目的站选择':'展开目的站选择');
 if(open){renderDestinationGroups();positionDestinationPanel();}
}
function setCostMode(kind){
 if(kind===$('transport').value)return;
 $('transport').value=kind;$('destination').value='';pickedDestination='';
 mode();paintCostMode();toggleDestinationPanel(false);renderDestinationGroups();invalidate();
}
document.querySelectorAll('[data-cost-mode]').forEach(b=>b.addEventListener('click',()=>setCostMode(b.dataset.costMode)));
$('cost-destination-toggle').addEventListener('click',()=>{
 const open=$('cost-destination-panel').hidden;
 toggleDestinationPanel(open);
 if(open)$('destination').focus();
});
$('destination').addEventListener('focus',()=>{if(!suppressDestinationFocus)toggleDestinationPanel(true);});
$('destination').addEventListener('input',()=>{pickedDestination='';toggleDestinationPanel(true);});
$('destination').addEventListener('keydown',e=>{
 if(e.key==='Escape'&&!$('cost-destination-panel').hidden){e.preventDefault();toggleDestinationPanel(false);}
 if(e.key==='ArrowDown'){
  if($('cost-destination-panel').hidden)toggleDestinationPanel(true);
  const first=$('cost-destination-groups').querySelector('button');
  if(first){e.preventDefault();first.focus();}
 }
});
$('cost-destination-groups').addEventListener('click',e=>{
 const option=e.target.closest('[data-choose-destination]');
 if(!option)return;
 pickedDestination=option.dataset.chooseDestination;$('destination').value=pickedDestination;
 toggleDestinationPanel(false);invalidate();
 $('destination').dispatchEvent(new Event('change',{bubbles:true}));
 if(e.detail===0)focusDestinationWithoutOpening();
});
function focusDestinationWithoutOpening(){
 suppressDestinationFocus=true;$('destination').focus();suppressDestinationFocus=false;
}
$('cost-destination-groups').addEventListener('keydown',e=>{
 if(e.key==='Escape'){
  e.preventDefault();toggleDestinationPanel(false);focusDestinationWithoutOpening();return;
 }
 if(e.key==='ArrowDown'||e.key==='ArrowUp'){
  const list=[...$('cost-destination-groups').querySelectorAll('button')],index=list.indexOf(document.activeElement);
  if(index>=0){e.preventDefault();list[(index+(e.key==='ArrowDown'?1:-1)+list.length)%list.length].focus();}
 }
});
document.addEventListener('pointerdown',e=>{
 if(!e.target.closest('.cost-destination-field'))toggleDestinationPanel(false);
});
document.addEventListener('focusin',e=>{if(!e.target.closest('.cost-destination-field'))toggleDestinationPanel(false);});
window.addEventListener('resize',positionDestinationPanel);
window.addEventListener('scroll',positionDestinationPanel,{passive:true});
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
 if(!selected){$('result').replaceChildren();return;}
 const issues=(selected.result.pending||[]).filter(Boolean);
 const status=issues.length?'<span class="pending">'+esc(issues.join('；'))+'</span>':'';
 $('result').innerHTML=($('alternatives').hidden?'<span>当前方案：'+esc(selected.label)+'</span>':'')+status;
}
$('segments').onchange=e=>{if(e.target.hasAttribute('data-pickup')){activeInput.pickupQuoteId=e.target.value;delete activeInput.pickupOverride;const previous=selected.id;combinationIndex=null;clearCombinationView();matches=estimateLcl(activeInput,data);selected=matches.find(m=>m.id===previous)||matches[0];segments();show();renderCombinationAudit();return;}const key=e.target.dataset.segment;if(!key||!activeInput)return;choices[key]=e.target.value;selected=estimateFcl(activeInput,data,choices);segments();show();};
$('goods').onsubmit=async e=>{e.preventDefault();if(busy)return;busy=true;$('compute').disabled=true;const input=read(),fingerprint=JSON.stringify(input);invalidate();try{$('notice').textContent='正在读取最新采购价格…';await loadData(input);if(JSON.stringify(read())!==fingerprint){$('notice').textContent='输入已变化，请重新核算。';return;}activeInput=input;
 if(input.transport==='fcl'){matches=estimateFclVariants(input,data,{limit:35});selected=matches[0]||null;if(!selected&&input.station?.trim()){selected=estimateFcl(input,data,choices);matches=[selected];}}else{matches=estimateLcl(input,data);selected=matches[0]||null;}
 $('options').innerHTML=matches.map((m,i)=>`<option value="${i}">${esc(m.label)} · USD ${m.result.cost.toFixed(2)}${m.result.complete?'':' · 参考'}</option>`).join('');$('alternatives').hidden=matches.length<2;segments();show();renderCombinationAudit();$('notice').textContent='已按路线及规格匹配采购价格；有效期展示在报价结果下方，不作为匹配限制。';
 }catch(error){selected=null;$('segments').innerHTML='';$('result').textContent=error.message;$('cost-selection').hidden=true;$('notice').textContent='测算未完成：'+error.message;}finally{busy=false;$('compute').disabled=false;}};
$('options').onchange=()=>{selected=matches[Number($('options').value)]||matches[0];segments();show();};
async function start(){if(!syncAuthShell())return;try{suppliers=await listSuppliers();await loadDestinationChoices().catch(()=>{$('cost-destination-help').textContent='站点列表暂不可用，可直接输入目的站。';});}catch(error){$('notice').textContent=error.message;}}
$('login-form').onsubmit=async e=>{e.preventDefault();try{const f=new FormData(e.target);await login(f.get('email'),f.get('password'));e.target.reset();await start();}catch(error){$('notice').textContent=error.message;}};start();
