import {beijingDate} from './approved-sales-model.js';
export function publicationBadge(quote,adoption,today){
 if(quote===null)return ['unknown','官网状态未知'];
 if(!quote)return ['none','官网未采用'];
 if(quote.valid_until<today)return ['none','官网已过期'];
 const price=Number(quote.unit_price_low);
 if(price!==adoption?.amount||Number(quote.unit_price_high)!==price)
  return ['changed','待同步 · 官网 USD '+price.toLocaleString('en-US')];
 if(quote.valid_from>today)return ['future','已采用 · '+quote.valid_from+' 生效'];
 return ['live','官网已采用'];
}
import {reviewFcl} from './fcl-review.js';
import {previewAdoption} from './adoption-preview.js';
import {cloudRequest,currentUser} from './cloud.js';
import {railUnit} from './rail-unit.js';
import {websiteAdoption,planTableAdoption,sameAdoptionPrices} from './table-sale-adoption.js';

// All surcharges use the same currency AND billing unit as their purchase-rate component.
export const DEFAULT_OPERATION_PERCENT=10;
export const percentFor=(record,key)=>record?.operation_percentages?.[key]??DEFAULT_OPERATION_PERCENT;
export function purchaseFields(kind,row){
 const q=row?.quote||{};
 if(kind==='lcl_plan'){
  try{return [{key:'unit',label:'铁路计费方',purchase:(row.inputs?.railUnitCost?.unit??railUnit(row.inputs).unit),unit:'计费方'}];}
  catch{return [{key:'unit',label:'铁路计费方',purchase:null,unit:'计费方'}];}
 }
 if(kind!=='domestic')return [{key:'price',label:'每'+(q.unit||'单位'),purchase:q.price,unit:q.unit||''}];
 if(q.sharedPickup||q.rule==='tier')return (q.tiers||[]).map((t,i)=>({key:'tier_'+i,label:(t.minVolume??0)+'–'+(t.maxVolume??'∞')+'方 / '+(t.minWeight??0)+'–'+(t.maxWeight??'∞')+'kg',purchase:t.amount,unit:t.unit==='cbm'?'CBM':t.unit==='billable'?'计费方':'票'}));
 if(q.rule==='fixed')return [{key:'fixed',label:'每票',purchase:q.fixed,unit:'票'}];
 return [{key:'cbm',label:'每方',purchase:q.cbm,unit:'CBM'},{key:'ton',label:'每吨',purchase:q.ton,unit:'吨'}];
}
export function sellingPrice(purchase,fee=0){
 if(purchase===null||purchase===undefined||purchase===''||!Number.isFinite(Number(purchase))||Number(purchase)<0)return null;
 if(!Number.isFinite(fee)||fee<0)throw Error('操作费必须为非负数');
 return Math.round((Number(purchase)+fee)*10000)/10000;
}
export function operationFeeTotal(purchase,fixed=0,percent=0){
 if(purchase===null||purchase===undefined||!Number.isFinite(Number(purchase)))return null;
 if(!Number.isFinite(fixed)||fixed<0||!Number.isFinite(percent)||percent<0)throw Error('操作费金额与比例必须为非负数');
 return Math.round((fixed+Number(purchase)*percent/100)*10000)/10000;
}
export function changeOperationFee(current,mode,amount){
 if(!Number.isFinite(amount)||amount<0)throw Error('操作费变更必须为非负金额');
 if(!Number.isFinite(current)||current<0)throw Error('原操作费无效');
 const next=mode==='set'?amount:mode==='add'?current+amount:mode==='subtract'?current-amount:NaN;
 if(!Number.isFinite(next)||next<0)throw Error('减少金额不能超过现有操作费');
 return Math.round(next*10000)/10000;
}
export function compatibleFeeBatch(kind,items,key){
 if(!items.length)throw Error('没有选中的采购价格');
 const dimensions=new Set();
 for(const row of items){
  const field=purchaseFields(kind,row).find(f=>f.key===key);
  if(!field||field.purchase===null||!Number.isFinite(Number(field.purchase)))throw Error('部分记录缺少同类采购价，不能批量加费');
  const currency=kind==='lcl_plan'?'USD':row.quote?.currency;
  if(!currency||!['USD','CNY','EUR'].includes(currency))throw Error('请先确定所有记录的币种');
  dimensions.add(currency+'|'+field.unit+'|'+(key.startsWith('tier_')?field.label:''));
 }
 if(dimensions.size!==1)throw Error('所选价格币种、计价单位或阶梯条件不一致，请缩小筛选范围');
 return true;
}
const escaped=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const config={
 '/fcl-rail.html':['fcl_rail','#fcl-rows','freight_fcl_rail_rates'],
 '/trucking.html':['trucking','#trucking-rows','freight_trucking_rates'],
 '/container-rental.html':['rental','#rental-rows','freight_container_rental_rates'],
 '/rates.html':['domestic','#rows','freight_domestic_rates'],
 '/pickup-rates.html':['domestic','#rows','freight_domestic_rates'],
 '/rail-rates.html':['lcl_plan','#history','freight_rail_plans']
};
export function websiteRateBlocker(kind,row,today=new Date().toISOString().slice(0,10)){
 if(!row||row.status!=='confirmed')return '采购价格未启用';
 if(kind==='lcl_plan'){
  if(row.inputs?.railUnitCost?.complete!==true)return '拼箱费用未核实完整，不能对外发布';
  if(!(Number(row.inputs.railUnitCost.unit)>0&&Number(row.inputs.railUnitCost.ratio)>0))return '铁路单价或重抛比无效';
  if(Number(row.inputs.railUnitCost.fees||0)!==0)return '仍有另计票费，不能只展示单位费';
  if(row.valid_from&&row.valid_from>today||row.valid_until&&row.valid_until<today)return '采购价不在有效期内';
  return null;
 }
 if(kind!=='fcl_rail')return '此采购费用不能单独发布为铁路运费';
 const q=row.quote||{};
 if(q.scope!=='站到站'||!['20尺','20GP','40HQ','45HQ'].includes(q.container)||!['SOC','COC'].includes(q.equipment))return '计价范围、箱型或SOC/COC尚不符合官网规则';
 if(q.unit!=='柜'&&q.unit!==q.container)return '计价单位与箱型不匹配';
 if(q.currency!=='USD'||!(Number(q.price)>0))return '采购价必须是正数美元运费';
 if((q.fees||[]).length)return '存在另计费用，须先完成成本核实';
 if(q.validFrom&&q.validFrom>today||q.validUntil&&q.validUntil<today)return '采购价不在有效期内';
 return null;
}
export function mountOperationFees(){
 const configuration=config[location.pathname];if(!configuration)return;
 const [kind,selector,sourceTable]=configuration;
 const isPickup=location.pathname==='/pickup-rates.html';
 const websiteEligiblePage=['fcl_rail','lcl_plan'].includes(kind);
 const body=document.querySelector(selector),table=body?.closest('table');if(!body||!table)return;
 let saved=new Map(),sourceRows=new Map(),selected=new Set(),busy=false,booted=false,loading=false,viewMode='all';
 const notice=document.createElement('div');notice.className='sale-toolbar';
 notice.innerHTML='<div class="sale-guide"><strong>'+(websiteEligiblePage?'卖价 · 内部与官网共用':'内部参考卖价')+'</strong><span>'+(websiteEligiblePage?'绿色表示官网正在使用当前卖价，橙色表示官网仍在使用旧价。':'本分项只用于内部，不单独发布。')+'</span></div><div class="sale-actions"><label class="sale-view-label">查看状态<select data-view><option value="all">当前全部</option><option value="review">待启用</option><option value="ready">已启用</option></select></label><button type="button" class="secondary" data-select>选中本页</button><button type="button" class="secondary" data-clear>取消选择</button><span data-count>已选0条</span><button type="button" data-bulk>批量调整操作费</button>'+(websiteEligiblePage?'<button type="button" class="secondary" data-adopt>官网采用所选卖价</button>':'')+'</div><p class="sale-status" data-message role="status" aria-live="polite"></p>';
 if(isPickup){
   notice.classList.add('pickup-compact-toolbar');
   notice.innerHTML='<div class="pickup-toolbar-inner"><strong>提货报价维护</strong><span>采购阶梯价 → 默认10%操作费 → 卖价自动计算</span><label class="sale-view-label">筛选 <select data-view><option value="all">全部</option><option value="review">待启用</option><option value="ready">已启用</option></select></label><button type="button" class="secondary" data-select>选择本页</button><button type="button" class="secondary" data-clear>取消选择</button><span data-count>已选0条</span><button type="button" data-bulk>批量修改操作费</button></div><p class="sale-status" data-message role="status" aria-live="polite"></p>';
 }
 table.closest('.panel').insertBefore(notice,table.closest('.table-wrap'));
 const message=t=>{notice.querySelector('[data-message]').textContent=t;};
 const coverage=document.createElement('p');
 if(websiteEligiblePage){
  notice.id='website-sale-adoption';
  notice.tabIndex=-1;
  if(location.hash==='#'+notice.id){
   const guide=notice.querySelector('.sale-guide span');
   guide.textContent='先看下方不可采用原因；核对价格及有效期，再选择需要官网采用的卖价。';
   const workspace=notice.closest('#workspace');
   const locate=()=>{
    if(workspace?.hidden)return;
    observer.disconnect();
    requestAnimationFrame(()=>{notice.scrollIntoView({block:'start'});notice.focus({preventScroll:true});});
   };
   const observer=new MutationObserver(locate);
   if(workspace)observer.observe(workspace,{attributes:true,attributeFilter:['hidden']});
   locate();
  }
  coverage.className='sale-status';
  coverage.setAttribute('role','status');
  notice.append(coverage);
 }
 let published=null,publicationRequest=0;
 async function readPublished(){
  if(!websiteEligiblePage)return;
  const request=++publicationRequest;
  const data=new Map();
  try{
   for(let offset=0;;offset+=500){
    const rows=await cloudRequest('freight_public_quotes?select=id,pricing_meta,unit_price_low,unit_price_high,valid_from,valid_until&status=eq.active&approved_at=not.is.null&approved_by=not.is.null&order=id.asc&limit=500&offset='+offset);
    for(const item of rows){
     const meta=item.pricing_meta;
     if(meta?.priceSource==='cost_table'&&meta.sourceKind===kind)data.set(meta.sourceId,item);
    }
    if(rows.length<500)break;
   }
   if(request===publicationRequest)published=data;
  }catch{if(request===publicationRequest)published=null;}
 }
 let coverageRequest=0;
 async function checkCoverage(){
  if(!websiteEligiblePage)return;
  const request=++coverageRequest;
  const mode=kind==='fcl_rail'?'fcl':'lcl';
  const replaced=new Set([...sourceRows.values()].map(row=>row.supersedes_id).filter(Boolean));
  const rows=[...sourceRows.values()].filter(row=>!replaced.has(row.id));
  const plan=planTableAdoption(kind,rows,row=>saved.get(row.id));
  const reasons=new Map();
  for(const item of plan.skip)reasons.set(item.reason,(reasons.get(item.reason)||0)+1);
  const today=beijingDate();
  const summary=(published?'官网生效中 '+[...published.values()].filter(q=>q.valid_from<=today&&q.valid_until>=today).length+' 条。':'官网采用状态读取失败。')+'已加载 '+rows.length+' 条，可供官网采用 '+plan.adopt.length+' 条。';
  const skipped=[...reasons].map(([reason,count])=>reason+' '+count+' 条').join('，');
  coverage.textContent=summary+'正在核对官网…';
  try{
   const routes=await cloudRequest('rpc/freight_website_approved_destinations',{method:'POST',body:'{}'});
   if(request!==coverageRequest)return;
   const count=routes.filter(row=>row.transport===mode).length;
   coverage.textContent=summary+(count?'官网当前有价线路 '+count+' 条。':'官网当前无有效线路，请核对卖价和有效期后勾选采用。')+skipped;
  }catch{
   if(request===coverageRequest)coverage.textContent=summary+'官网线路核验失败，请刷新复核。'+skipped;
  }
 }
 function ensureHeaders(){
  const head=table.querySelector('thead tr');if(!head)return;
  for(const key of (isPickup?['operation-fee']:['operation-fee','selling-price']))if(!head.querySelector('th[data-col="'+key+'"]')){
   const th=document.createElement('th');th.dataset.col=key;th.className='sale-col';
   th.textContent=key==='operation-fee'?(isPickup?'卖价 / 操作费':'操作费（加价）'):(websiteEligiblePage?'卖价':'内部参考卖价');
   head.insertBefore(th,head.lastElementChild);
  }
 }
 const idFor=tr=>tr.dataset.saleRow||tr.querySelector('[data-select]')?.dataset.select||tr.querySelector('[data-rail-select]')?.dataset.railSelect;
 function updateCount(){notice.querySelector('[data-count]').textContent=(websiteEligiblePage?'卖价已选 ':'已选 ')+selected.size+' 条';}
 function renderCells(){
  ensureHeaders();
  const today=beijingDate();
  for(const tr of body.querySelectorAll(':scope > tr')){
   if(tr.querySelector('td[data-col="operation-fee"]'))continue;
   const id=idFor(tr);if(!id)continue;
   const row=sourceRows.get(id),record=saved.get(id),fs=row?purchaseFields(kind,row):[];
   const show=viewMode==='all'||viewMode==='ready'&&row?.status==='confirmed'||viewMode==='review'&&row?.status!=='confirmed';
   tr.hidden=!show;
   if(isPickup){
    const td=document.createElement('td');td.className='pickup-sale';td.dataset.col='operation-fee';
    if(!row){td.textContent='读取中';}
    else{
     const currency=row.quote?.currency||'USD';
     const prices=fs.map(f=>{
      const pct=Number(percentFor(record,f.key)),fixed=Number(record?.operation_fees?.[f.key]??0);
      const fee=operationFeeTotal(f.purchase,fixed,pct);
      const sell=sellingPrice(f.purchase,fee??0);
      return '<div class="pickup-sale-band"><div><small>'+escaped(f.label)+'</small><strong>'+escaped(currency)+' '+(sell===null?'—':sell.toLocaleString('en-US',{maximumFractionDigits:2}))+'</strong></div><div class="pickup-adjust-inputs"><label>加价 % <input type="number" min="0" max="300" step="any" data-fee-id="'+escaped(id)+'" data-fee-key="'+escaped(f.key)+'" data-fee-type="percent" value="'+escaped(pct)+'"></label><label>固定加价 <input type="number" min="0" step="any" data-fee-id="'+escaped(id)+'" data-fee-key="'+escaped(f.key)+'" data-fee-type="fixed" value="'+escaped(fixed)+'"></label></div></div>';
     }).join('');
     td.innerHTML='<label class="pickup-row-select"><input type="checkbox" data-fee-check="'+escaped(id)+'" '+(selected.has(id)?'checked':'')+' aria-label="选中此模板用于批量调整操作费">批量</label><details class="pickup-sale-details"><summary>查看3档卖价 / 修改操作费</summary>'+prices+'</details>';
    }
    tr.insertBefore(td,tr.lastElementChild);
    continue;
   }
   const op=document.createElement('td'),sale=document.createElement('td');op.className='sale-col';sale.className='sale-col';op.dataset.col='operation-fee';sale.dataset.col='selling-price';
   if(!row){op.textContent='读取中';sale.textContent='—';}
   else{
    const currency=kind==='lcl_plan'?'USD':row.quote?.currency||'';
    op.innerHTML='<div class="sale-cell"><input type="checkbox" data-fee-check="'+escaped(id)+'" '+(selected.has(id)?'checked':'')+' aria-label="选中操作费"><div class="sale-inputs">'+fs.map(f=>'<label>'+escaped(f.label)+' · 固定金额<input type="number" min="0" step="any" data-fee-id="'+escaped(id)+'" data-fee-key="'+escaped(f.key)+'" data-fee-type="fixed" value="'+escaped(record?.operation_fees?.[f.key]??0)+'" '+(f.purchase===null||f.purchase===undefined?'disabled title="请先补采购价"':'')+'></label><label>采购价比例 %<input type="number" min="0" max="300" step="any" data-fee-id="'+escaped(id)+'" data-fee-key="'+escaped(f.key)+'" data-fee-type="percent" value="'+escaped(percentFor(record,f.key))+'" '+(f.purchase===null||f.purchase===undefined?'disabled title="请先补采购价"':'')+'></label>').join('')+'</div></div>';
    const adoption=websiteEligiblePage?websiteAdoption(kind,row,record):null;
    if(adoption){
     const [state,label]=publicationBadge(published?published.get(id):null,adoption,today);
     const badge=document.createElement('span');
     badge.className='web-price-state '+state;
     badge.textContent=label;
     if(kind==='fcl_rail'){
      const cell=tr.lastElementChild.previousElementSibling;
      cell.querySelector('.web-price-state')?.remove();
      const mark=badge.cloneNode(true);
      mark.title=label;
      if(state==='changed')mark.textContent='待同步';
      if(state==='future')mark.textContent='待生效';
      cell.append(mark);
     }
     sale.append(badge);
    }
    sale.innerHTML+='<div class="sale-inputs">'+fs.map(f=>{const fixed=Number(record?.operation_fees?.[f.key]??0),percent=Number(percentFor(record,f.key)),fee=operationFeeTotal(f.purchase,fixed,percent),value=sellingPrice(f.purchase,fee??0);return '<div class="sale-result"><small>'+escaped(f.label)+'</small><strong>'+ (value===null?'采购价待补':escaped(currency)+' '+(adoption?.amount??value).toLocaleString('en-US',{maximumFractionDigits:4}))+'</strong><small>'+(value===null?'需先填写采购价':escaped(currency)+' '+Number(f.purchase).toLocaleString('en-US',{maximumFractionDigits:2})+' + '+escaped(currency)+' '+Number(fee).toLocaleString('en-US',{maximumFractionDigits:2}))+'</small></div>'; }).join('')+'</div>'+(adoption&&adoption.reason?'<small class="sale-public-hint">'+escaped(adoption.reason?'仅内部 · '+adoption.reason:'可供官网采用 · '+adoption.source.from+' 至 '+adoption.source.until)+'</small>':'');
   }
   tr.insertBefore(op,tr.lastElementChild);tr.insertBefore(sale,tr.lastElementChild);
  }
  updateCount();
 }
 function redraw(){for(const td of body.querySelectorAll('td[data-col="operation-fee"],td[data-col="selling-price"],td[data-col="public-rate"]'))td.remove();renderCells();}
 async function refreshPrices(){
  [sourceRows,saved]=await Promise.all([refreshSource(),refreshSaved(),readPublished()]);
  redraw();
  void checkCoverage();
 }
 async function refreshSource(){
  const all=[];for(let offset=0;offset<10000;offset+=500){
   const extra=location.pathname==='/pickup-rates.html'?'&kind=eq.pickup':'';
   const b=await cloudRequest(sourceTable+'?select=*&order=created_at.desc,id.asc&limit=500&offset='+offset+extra);all.push(...b);if(b.length<500)break;
  }
  return new Map(all.map(r=>[r.id,r]));
 }
 async function refreshSaved(){
  const all=[];for(let offset=0;offset<10000;offset+=500){
   const b=await cloudRequest('freight_purchase_selling_prices?select=*&source_kind=eq.'+kind+'&order=source_id.asc&limit=500&offset='+offset);all.push(...b);if(b.length<500)break;
  }
  return new Map(all.map(r=>[r.source_id,r]));
 }
 async function persist(row,key,fee,type='fixed'){
  const field=purchaseFields(kind,row).find(f=>f.key===key);
  if(!field||field.purchase===null||field.purchase===undefined)throw Error('采购价不存在，不能设置操作费');
  if(!Number.isFinite(fee)||fee<0||type==='percent'&&fee>300)throw Error('操作费比例须在0–300%之间，固定操作费必须非负');
  const currency=kind==='lcl_plan'?'USD':row.quote?.currency;
  if(!['USD','CNY','EUR'].includes(currency))throw Error('采购价币种待确认');
  const old=saved.get(row.id),fieldName=type==='percent'?'operation_percentages':'operation_fees';
  const next={...(old?.[fieldName]||{}),[key]:fee};
  const result=await cloudRequest('freight_purchase_selling_prices?on_conflict=source_kind,source_id',{
   method:'POST',headers:{Prefer:'resolution=merge-duplicates,return=representation'},
   body:JSON.stringify({source_kind:kind,source_id:row.id,currency,[fieldName]:next,updated_at:new Date().toISOString()})
  });
  if(!Array.isArray(result)||result.length!==1)throw Error('保存未成功，请检查权限');
  saved.set(row.id,result[0]);
 }
 body.addEventListener('change',async e=>{
  if(e.target.matches('[data-fee-check]')){const id=e.target.dataset.feeCheck;e.target.checked?selected.add(id):selected.delete(id);updateCount();return;}
  const input=e.target.closest('input[data-fee-id]');if(!input||busy)return;
  const row=sourceRows.get(input.dataset.feeId);if(!row)return;
  const amount=Number(input.value);
  const feeType=input.dataset.feeType||'fixed';
  const savedField=feeType==='percent'?'operation_percentages':'operation_fees';
  if(input.value.trim()===''||!Number.isFinite(amount)||amount<0||feeType==='percent'&&amount>300){message('操作费不能为负；比例范围0–300%，0表示不加价');input.value=(feeType==='percent'?percentFor(saved.get(row.id),input.dataset.feeKey):(saved.get(row.id)?.operation_fees?.[input.dataset.feeKey]??0));return;}
  busy=true;input.disabled=true;
  try{await persist(row,input.dataset.feeKey,amount,feeType);message('固定金额和采购价比例已保存；卖价已自动更新');}
  catch(err){message('保存失败：'+err.message);input.value=saved.get(row.id)?.[savedField]?.[input.dataset.feeKey]??0;}
  finally{busy=false;redraw();}
 });
 notice.querySelector('[data-view]').onchange=e=>{viewMode=e.target.value;redraw();};
 notice.querySelector('[data-select]').onclick=()=>{for(const el of body.querySelectorAll('tr:not([hidden]) [data-fee-check]')){el.checked=true;selected.add(el.dataset.feeCheck);}updateCount();};
 notice.querySelector('[data-clear]').onclick=()=>{selected.clear();for(const el of body.querySelectorAll('[data-fee-check]'))el.checked=false;updateCount();};
 function askAdoption({adopt,skip},prefix=''){
  const lines=adopt.slice(0,6).map(x=>x.row.origin+' → '+x.row.destination+' · '+(x.source.box?x.source.box+' '+x.source.equipment+' · ':'')+'USD '+x.amount+' · '+x.source.from+' 至 '+x.source.until);
  return confirm(prefix+'确认官网采用 '+adopt.length+' 条当前卖价？\n'+lines.join('\n')+
   (adopt.length>6?'\n另有 '+(adopt.length-6)+' 条。':'')+(skip.length?'\n跳过 '+skip.length+' 条不符合条件的记录。':'')+
   '\n只发布站到站销售价，不公开采购成本。');
 }
 async function syncAdoption(plan){
  const r=await cloudRequest('rpc/freight_publish_table_selling_prices',{method:'POST',body:JSON.stringify({p_kind:kind,p_quotes:plan.adopt.map(x=>x.payload)})});
  const d=r?.[0];if(!d||d.published_count+d.unchanged_count!==plan.adopt.length)throw Error('同步结果待确认，请先到成本测算查看状态。');
  await readPublished();redraw();void checkCoverage();
  return '官网同步 '+d.published_count+' 条'+(d.scheduled_count?'（'+d.scheduled_count+' 条到生效日展示）':'')+(d.unchanged_count?'，'+d.unchanged_count+' 条无需改动':'')+(plan.skip.length?'，跳过 '+plan.skip.length+' 条不符合条件':'');
 }
 const manualAdopt=notice.querySelector('[data-adopt]');
 if(manualAdopt&&kind==='fcl_rail'){
  const review=document.createElement('button');
  review.type='button';
  review.textContent='批量核实';
  review.title='优先使用采购表左侧勾选，未选择时使用卖价栏';
  review.onclick=()=>{
   if(busy||loading||!booted){alert('价格仍在加载，请稍后再试。');return;}
   reviewFcl({body,selected,sourceRows,saved,
    verify:(items,basis)=>cloudRequest('rpc/freight_verify_fcl_prices',{
     method:'POST',body:JSON.stringify({p_rows:items,p_basis:basis})
    }),
    afterReview:async ids=>{
     const detail={ids};
     loading=true;
     try{
      body.dispatchEvent(new CustomEvent('verified-fcl-selection',{detail}));
      await detail.ready;
      selected.clear();
      for(const id of ids)selected.add(id);
      await refreshPrices();
      if(ids.some(id=>!sourceRows.has(id)))throw Error('新版本未加载');
      message('已核实 '+ids.length+' 条，请核对官网卖价。');
      previewAdoption({kind,body,selected,sourceRows,saved,publish:syncAdoption,message});
     }finally{loading=false;}
    }
   });
  };
  manualAdopt.before(review);
 }
 if(manualAdopt){
  const choose=document.createElement('button');
  choose.type='button';
  choose.className='secondary';
  choose.textContent='仅选本页可采用价';
  choose.onclick=()=>{
   if(busy||loading)return;
   const eligible=[];
   for(const el of body.querySelectorAll('tr:not([hidden]) [data-fee-check]')){
    const id=el.dataset.feeCheck,row=sourceRows.get(id);
    if(!row||websiteAdoption(kind,row,saved.get(id)).reason)continue;
    eligible.push(el);
   }
   if(!eligible.length){
    alert('本页没有符合官网条件的卖价。请核对采购状态、计价范围和有效期。原勾选已保留。');
    return;
   }
   notice.querySelector('[data-clear]').click();
   for(const el of eligible){selected.add(el.dataset.feeCheck);el.checked=true;}
   updateCount();
   message('本页选中 '+selected.size+' 条，核对后点击“官网采用所选卖价”。');
  };
  manualAdopt.before(choose);
 }
 if(manualAdopt)manualAdopt.onclick=()=>{
  if(busy||loading||!booted){
   alert('价格正在读取或保存，请稍后重试。若加载失败，请刷新页面。');
   return;
  }
  previewAdoption({kind,body,selected,sourceRows,saved,publish:syncAdoption,message});
 };
 notice.querySelector('[data-bulk]').onclick=()=>{
  const ids=[...selected].filter(id=>sourceRows.has(id));if(!ids.length)return message('先在操作费列勾选记录');
  if(ids.length>500)return message('单次最多修改500条');
  const rows=ids.map(id=>sourceRows.get(id));
  const choices=purchaseFields(kind,rows[0]);if(!choices.length)return message('采购价格暂未录入');
  const dialog=document.createElement('dialog');dialog.className='supplier-quote-dialog fee-dialog';
  dialog.innerHTML='<form><div class="dialog-heading"><h2>批量操作费 · '+ids.length+'条</h2><button type="button" class="secondary" data-close>关闭</button></div><div class="fields"><label>费用项目<select name="field">'+choices.map(f=>'<option value="'+escaped(f.key)+'">'+escaped(f.label)+'</option>').join('')+'</select></label><label>操作费方式<select name="feeType"><option value="fixed">固定金额（原币种）</option><option value="percent">按采购价比例（%）</option></select></label><label>调整方式<select name="mode"><option value="set">统一设置</option><option value="add">每条增加</option><option value="subtract">每条减少</option></select></label><label>调整数值（金额或百分比）<input name="amount" type="number" min="0" step="any" required></label></div><p class="subtle">操作费 = 固定金额 + 采购价 × 百分比；卖价 = 采购价 + 操作费，不覆盖采购价。同一批需币种、单位、阶梯范围一致。</p>'+(websiteEligiblePage?'<p><label><input type="checkbox" name="adopt" value="yes"> 保存后官网采用符合条件的卖价（按原有效期）</label></p>':'')+'<p data-error role="alert"></p><footer><button type="submit">预览并确认</button></footer></form>';
  document.body.append(dialog);dialog.querySelector('[data-close]').onclick=()=>dialog.close();dialog.onclose=()=>dialog.remove();
  dialog.querySelector('form').onsubmit=async e=>{
   e.preventDefault();if(busy)return;
   const v=Object.fromEntries(new FormData(e.target)),amount=Number(v.amount);
   try{
    if(v.amount.trim()==='')throw Error('请输入操作金额');
    compatibleFeeBatch(kind,rows,v.field);
    if(v.feeType==='percent'&&amount>300)throw Error('百分比范围0–300%');
    const fieldName=v.feeType==='percent'?'operation_percentages':'operation_fees';
    const updates=rows.map(row=>({row,value:changeOperationFee(Number(v.feeType==='percent'?percentFor(saved.get(row.id),v.field):(saved.get(row.id)?.operation_fees?.[v.field]??0)),v.mode,amount)}));
    if(v.feeType==='percent'&&updates.some(x=>x.value>300))throw Error('调整后比例超过300%');
    const summary='调整 '+rows.length+' 条记录的操作费，采购价不变。';
    const overrides=new Map(updates.map(x=>{const before=saved.get(x.row.id)||{};return [x.row.id,{...before,[fieldName]:{...before[fieldName],[v.field]:x.value}}];}));
    const preview=v.adopt==='yes'&&websiteEligiblePage?planTableAdoption(kind,rows,row=>overrides.get(row.id)):null;
    if(preview?.adopt.length){if(!askAdoption(preview,summary+'\n'))return;}
    else if(!confirm(summary+(preview?'\n这批没有符合官网条件的价格，将只保存内部卖价。':'')))return;
    busy=true;let done=0,failed='',syncResult='';
    dialog.querySelector('button[type="submit"]').disabled=true;
    for(const x of updates){try{await persist(x.row,v.field,x.value,v.feeType);done++;}catch(err){failed=err.message;break;}}
    if(!failed&&preview?.adopt.length){
      const actual=planTableAdoption(kind,rows,row=>saved.get(row.id));
      if(!sameAdoptionPrices(preview,actual))syncResult='；官网未同步：保存后价格和确认预览不一致';
      else try{syncResult='；'+await syncAdoption(actual);}catch(err){syncResult='；官网未同步：'+err.message;}
    }
    if(failed&&preview)syncResult='；未同步官网';
    if(preview&&!preview.adopt.length&&!failed)syncResult='；官网未同步：没有符合条件的价格';
    selected.clear();redraw();dialog.close();
    message('内部卖价已重算 '+done+'/'+updates.length+' 条'+(failed?'，中断原因：'+failed:'')+syncResult);
   }catch(err){dialog.querySelector('[data-error]').textContent=err.message;}
   finally{busy=false;}
  };
  dialog.showModal();
 };
 // Dynamic source tables re-render on page and filter changes.
 const observer=new MutationObserver(()=>{renderCells();if(!loading&&currentUser()&&[...body.querySelectorAll(':scope > tr')].some(tr=>{const id=idFor(tr);return id&&!sourceRows.has(id);})){
  loading=true;queueMicrotask(async()=>{try{await refreshPrices();}catch(e){message(e.message);}finally{loading=false;}});}});
 observer.observe(body,{childList:true});
 async function boot(){
  if(booted||!currentUser())return;booted=true;
  try{await refreshPrices();}
  catch(e){booted=false;message('操作费加载失败：'+e.message);}
 }
 void boot();
 const authObserver=new MutationObserver(()=>{if(currentUser())void boot();});
 authObserver.observe(document.documentElement,{attributes:true,attributeFilter:['class']});
}
if(typeof document!=='undefined')mountOperationFees();
