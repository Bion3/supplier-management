import {cloudRequest,currentUser} from './cloud.js';
import {beijingDate,eligibleSalesSources,buildApprovedSaleDraft,filterSaleRows,saleDraftIssue,salePublishSelection} from './approved-sales-model.js';
const $=id=>document.getElementById('sale-'+id);
const section=document.getElementById('sales-publish');
const state={rows:[],sources:[],busy:false,loaded:false,selected:new Set()};
const tell=(id,message)=>{$(id).textContent=message;};
const cfg={fcl:['freight_fcl_rail_rates','id,origin,destination,status,supersedes_id,quote'],lcl:['freight_rail_plans','id,origin,destination,status,supersedes_id,inputs,valid_from,valid_until']};
const priceSummary=r=>r.transport==='fcl'?[r.container,r.equipment].join(' '):'拼箱 1:'+r.ratio;
const lane=r=>r.origin+' → '+r.destination;
const fmt=r=>'USD '+r.unit_price_low+'–'+r.unit_price_high+(r.transport==='fcl'?'/箱':'/计费方')+'；最低运费 '+r.minimum_charge+'，票费 '+r.shipment_fee;
const visibleRows=()=>filterSaleRows(state.rows,{transport:$('filter-type').value,status:$('filter-status').value,query:$('filter-lane').value});
let paintEpoch=0,loadEpoch=0,opening=null;
function render(){
 const ticket=++paintEpoch,panel=$('rows'),today=beijingDate(),visible=visibleRows();
 const eligible=visible.filter(r=>!saleDraftIssue(r,today));
 const live=new Set(eligible.map(r=>r.id));
 for(const key of state.selected)if(!live.has(key))state.selected.delete(key);
 $('select-all').disabled=state.busy||!eligible.length;
 $('select-all').checked=eligible.length>0&&state.selected.size===eligible.length;
 $('select-all').indeterminate=state.selected.size>0&&state.selected.size<eligible.length;
 $('publish-selected').disabled=state.busy||!state.selected.size;
 $('selection').textContent=`已选 ${state.selected.size} / 可发布 ${eligible.length}；当前筛选 ${visible.length} 条`;
 const nodes=document.createDocumentFragment();
 if(!visible.length){
  const p=document.createElement('p');p.textContent=state.loaded?'当前筛选暂无销售报价。':'正在读取销售报价…';nodes.append(p);
 }
 for(const r of visible){
  const item=document.createElement('article'),title=document.createElement('strong'),p=document.createElement('p');
  const issue=saleDraftIssue(r,today);
  const status=r.status==='active'?(r.valid_from>today?'待生效':r.valid_until<today?'已过期':'官网展示中'):r.status==='draft'?'草稿':'已下架';
  title.textContent=lane(r)+' · '+priceSummary(r)+' · '+status;
  p.textContent=(r.display_kind==='reference'?'公开参考价':'销售价')+'｜'+fmt(r)+'｜'+r.valid_from+' 至 '+r.valid_until;
  if(r.status==='draft'){
   const label=document.createElement('label'),cb=document.createElement('input');cb.type='checkbox';
   cb.checked=state.selected.has(r.id);cb.disabled=state.busy||!!issue;
   cb.setAttribute('aria-label','选择 '+lane(r)+' '+priceSummary(r));
   cb.onchange=()=>{if(ticket!==paintEpoch||state.busy)return;if(cb.checked)state.selected.add(r.id);else state.selected.delete(r.id);render();};
   label.append(cb,title);item.append(label);
  }else item.append(title);
  item.append(p);
  if(r.status==='draft'&&issue){const hint=document.createElement('small');hint.textContent='暂不可发布：'+issue;item.append(hint);}
  if(r.status==='active'){
   const b=document.createElement('button');b.type='button';b.className='secondary';b.textContent='下架';b.disabled=state.busy;
   b.onclick=()=>archive(r).catch(e=>tell('notice',e.message));item.append(b);
  }
  nodes.append(item);
 }
 panel.replaceChildren(nodes);
}
async function load(){
 const epoch=++loadEpoch,rows=[];
 for(let offset=0;;offset+=100){
  const chunk=await cloudRequest('freight_public_quotes?select=*&order=created_at.desc,id&limit=100&offset='+offset);
  rows.push(...chunk);if(chunk.length<100)break;
 }
 if(epoch===loadEpoch){state.rows=rows;state.loaded=true;render();}
}
function showSource(){
 const r=state.sources.find(v=>v.id===$('source').value);
 if(!r)return;
 const markup=r.transport==='lcl'?' /计费方；采购每票费 USD '+r.ticketCost:' /箱';
 tell('source-info',r.currency+' '+r.cost+markup+'；有效期 '+r.from+' 至 '+r.until+
   (r.notes?'\n采购条款：'+r.notes:'')+(r.fees?.length?'\n采购附加费：'+r.fees.map(f=>[f.name,f.currency,f.amount,f.unit].join(' ')).join('；'):''));
 for(const id of ['low','high','minimum','fee'])$(id).value='';
 $('checked').checked=false;
 $('from').min=$('until').min=r.from;$('from').max=$('until').max=r.until;
 $('from').value=r.from;$('until').value=r.until;
}
async function search(event){
 event?.preventDefault();if(state.busy)return;
 const mode=$('transport').value,[table,select]=cfg[mode],origin=$('origin').value.trim(),destination=$('destination').value.trim();
 if(!origin||!destination)return;
 $('draft-form').hidden=true;state.busy=true;tell('sources-status','查找已启用采购价…');
 try{
  const params=new URLSearchParams({select,origin:'eq.'+origin,destination:'eq.'+destination,order:'created_at.desc,id',limit:'501'});
  const candidates=await cloudRequest(table+'?'+params);
  if(candidates.length>500)throw Error('匹配版本过多，请核对起到站名称。');
  state.sources=eligibleSalesSources(candidates,mode);
  $('source').replaceChildren(...state.sources.map(r=>new Option((mode==='fcl'?r.box+' '+r.equipment+' · ':'')+r.currency+' '+r.cost+' · '+r.from+' 至 '+r.until,r.id)));
  tell('sources-status',state.sources.length?'可用 '+state.sources.length+' 条。先录入对客卖价，不会套用采购金额。':'没有在有效期内、费用口径符合的已启用版本。请留作人工询价。');
  if(state.sources.length){showSource();$('draft-form').hidden=false;}
 }finally{state.busy=false;}
}
async function action(fn){
 if(state.busy)return;state.busy=true;
 const controls=[...section.querySelectorAll('form button,#sale-refresh')];
 for(const control of controls)control.disabled=true;
 render();
 try{
  const done=await fn();
  try{await load();}catch{tell('notice','变更已保存；列表刷新失败，请点刷新。');return;}
  if(done)tell(...done);
 }finally{state.busy=false;for(const control of controls)control.disabled=false;render();}
}
async function publishSelected(){
 const visible=visibleRows(),expected=salePublishSelection(visible,state.selected);
 if(!expected.length)return;
 if(expected.length>1000)throw Error('每次最多发布 1000 条，请缩小筛选范围。');
 const chosen=new Set(expected.map(x=>x.id));
 const rows=visible.filter(x=>chosen.has(x.id));
 const preview=rows.slice(0,6).map(r=>lane(r)+' · '+priceSummary(r)+' · '+fmt(r)).join('\n');
 if(!confirm('确认把选中的 '+expected.length+' 条销售草稿发布到官网？\n'+preview+
  (rows.length>6?'\n另有 '+(rows.length-6)+' 条在当前选区':'')+'\n仅铁路站到站。采购成本不会公开。'))return;
 await action(async()=>{
  const r=await cloudRequest('rpc/freight_publish_approved_quotes',{method:'POST',body:JSON.stringify({p_quotes:expected})});
  if(r?.[0]?.published_count!==expected.length)throw Error('发布结果待确认，请先刷新列表，不要重复提交。');
  state.selected.clear();
  const future=r[0].scheduled_count;
  return ['notice',`已发布 ${expected.length} 条。`+(future?`其中 ${future} 条将在生效日显示。`:'')];
 });
}
async function archive(r){
 if(!confirm('确认下架：'+lane(r)+' · '+priceSummary(r)))return;
 await action(async()=>{
  const res=await cloudRequest('freight_public_quotes?id=eq.'+encodeURIComponent(r.id)+'&status=eq.active',{method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify({status:'inactive'})});
  if(res.length!==1)throw Error('记录已变化，请刷新重试。');
  return ['notice','已下架。'];
 });
}
$('select-all').onchange=e=>{state.selected.clear();if(e.target.checked){for(const row of visibleRows())if(!saleDraftIssue(row))state.selected.add(row.id);}render();};
$('publish-selected').onclick=()=>publishSelected().catch(e=>tell('notice',e.message));
for(const name of ['filter-type','filter-status','filter-lane'])$(name).addEventListener(name==='filter-lane'?'input':'change',()=>{state.selected.clear();render();});
$('source-search').onsubmit=e=>search(e).catch(e=>tell('sources-status',e.message));
$('source').onchange=showSource;
$('refresh').onclick=()=>load().catch(e=>tell('notice',e.message));
$('draft-form').onsubmit=e=>{
 e.preventDefault();if(state.busy)return;
 const source=state.sources.find(r=>r.id===$('source').value);
 const fields=Object.fromEntries(['fee','minimum','low','high','kind','from','until'].map(id=>[id,$(id).value]));
 action(async()=>{
  const {snapshot,quote}=buildApprovedSaleDraft(source,{...fields,checked:$('checked').checked});
  const s=await cloudRequest('freight_cost_snapshots',{method:'POST',headers:{Prefer:'return=representation'},body:JSON.stringify(snapshot)});
  if(s.length!==1)throw Error('成本快照未保存。');
  const rows=await cloudRequest('freight_public_quotes',{method:'POST',headers:{Prefer:'return=representation'},body:JSON.stringify({...quote,source_snapshot_id:s[0].id})});
  if(rows.length!==1)throw Error('未保存报价草稿。');
  $('filter-status').value='draft';
  if(!filterSaleRows(rows,{transport:$('filter-type').value,status:'draft',query:$('filter-lane').value}).length){
   $('filter-type').value=source.transport;$('filter-lane').value='';
  }
  state.selected.add(rows[0].id);
  $('list-title').scrollIntoView({block:'start'});
  return ['notice','销售草稿已保存并选中，尚未公开。'];
 }).catch(e=>tell('sources-status',e.message));
};
function ensureList(){
 if(!state.loaded&&!opening&&currentUser())opening=load().catch(e=>tell('notice',e.message)).finally(()=>{opening=null;});
}
function openPanel(){
 section.open=true;
 section.scrollIntoView({block:'start'});
 ensureList();
}
function bringSource(values){
 openPanel();
 if(!state.busy){
  for(const id of ['origin','destination','transport'])if(values[id]&&(id!=='transport'||cfg[values[id]]))$(id).value=values[id];
  if($('origin').value&&$('destination').value)search().catch(e=>tell('sources-status',e.message));
 }
}
section.addEventListener('toggle',()=>{if(section.open)ensureList();});
document.addEventListener('cost-sale-source',e=>bringSource(e.detail||{}));
document.getElementById('sale-jump').onclick=e=>{e.preventDefault();openPanel();};
if(location.hash==='#sales-publish')bringSource(Object.fromEntries(new URLSearchParams(location.search)));
