import {cloudRequest,currentUser} from './cloud.js';
import {beijingDate,eligibleSalesSources,buildApprovedSaleDraft} from './approved-sales-model.js';
const $=id=>document.getElementById(id);
const state={rows:[],sources:[],busy:false};
const tell=(id,message)=>{$(id).textContent=message;};
const cfg={fcl:['freight_fcl_rail_rates','id,origin,destination,status,supersedes_id,quote'],lcl:['freight_rail_plans','id,origin,destination,status,supersedes_id,inputs,valid_from,valid_until']};
const priceSummary=r=>r.transport==='fcl'?[r.container,r.equipment].join(' '):'拼箱 1:'+r.ratio;
const lane=r=>r.origin+' → '+r.destination;
const fmt=r=>'USD '+r.unit_price_low+'–'+r.unit_price_high+(r.transport==='fcl'?'/箱':'/计费方')+'；最低运费 '+r.minimum_charge+'，票费 '+r.shipment_fee;
function render(){
 const panel=$('rows');panel.replaceChildren();
 if(!state.rows.length){const p=document.createElement('p');p.textContent='暂无销售报价。';panel.append(p);return;}
 for(const r of state.rows){
  const item=document.createElement('article'),title=document.createElement('strong'),p=document.createElement('p');
  const today=beijingDate();
  const status=r.status==='active'?(r.valid_from>today?'待生效':r.valid_until<today?'已过期':'官网展示中'):r.status==='draft'?'草稿':'已下架';
  title.textContent=lane(r)+' · '+priceSummary(r)+' · '+status;
  p.textContent=(r.display_kind==='reference'?'公开参考价':'销售价')+'｜'+fmt(r)+'｜'+r.valid_from+' 至 '+r.valid_until;
  item.append(title,p);
  if(r.status==='active'||r.status==='draft'&&r.display_kind&&r.pricing_meta?.feeTermsChecked){
   const b=document.createElement('button');b.type='button';b.className='secondary';b.textContent=r.status==='active'?'下架':'确认发布';
   b.onclick=()=>mutate(r).catch(e=>tell('notice',e.message));item.append(b);
  }
  panel.append(item,document.createElement('hr'));
 }
}
async function load(){
 const rows=[];
 for(let offset=0;;offset+=100){
  const chunk=await cloudRequest('freight_public_quotes?select=*&order=created_at.desc,id&limit=100&offset='+offset);
  rows.push(...chunk);if(chunk.length<100)break;
 }
 state.rows=rows;render();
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
 const controls=[...document.querySelectorAll('#source-search button,#draft-form button,#rows button')];
 for(const control of controls)control.disabled=true;
 try{
  const done=await fn();
  try{await load();}catch{tell('notice','变更已保存；列表刷新失败，请点刷新。');}
  if(done)tell(...done);
 }finally{state.busy=false;for(const control of controls)control.disabled=false;}
}
async function mutate(r){
 const archive=r.status==='active';
 if(!confirm((archive?'确认下架：':'确认对外发布：')+lane(r)+' · '+priceSummary(r)+'\n'+fmt(r)+'\n'+r.valid_from+' 至 '+r.valid_until+'\n仅铁路站到站，不含门点和境外另计服务。'))return;
 await action(async()=>{
  const res=await cloudRequest('freight_public_quotes?id=eq.'+encodeURIComponent(r.id)+'&status=eq.'+(archive?'active':'draft'),{method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify({status:archive?'inactive':'active'})});
  if(res.length!==1)throw Error('记录已变化，请刷新重试。');
  return ['notice',archive?'已下架。':r.valid_from>beijingDate()?'已授权，生效日才会出价。':'已发布到官网报价。'];
 });
}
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
  return ['sources-status','销售草稿已保存，未公开。请在下方确认发布。'];
 }).catch(e=>tell('sources-status',e.message));
};
const searchParams=new URLSearchParams(location.search);
for(const id of ['origin','destination','transport'])if(searchParams.has(id))$(id).value=searchParams.get(id);
if(currentUser()){
 load().catch(e=>tell('notice',e.message));
 if($('origin').value&&$('destination').value)search().catch(e=>tell('sources-status',e.message));
}
