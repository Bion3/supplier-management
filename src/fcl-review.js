import {websiteAdoption} from './table-sale-adoption.js';

export function reviewCandidate(row,record){
 const q=row.quote;
 if(row.status!=='confirmed')return {reason:'未启用或已停用'};
 if(!q?.validUntil||!q.validFrom)return {reason:'缺有效期'};
 if(q.currency!=='USD'||q.unit!=='柜')return {reason:'非美元单柜价，请单独核价'};
 if(q.scope!=='站到站（仅人工核价）')return {reason:websiteAdoption('fcl_rail',row,record).reason||'已可直接采用'};
 if(!row.supplier_id)return {reason:'缺供应商'};
 const checked={...row,quote:{...q,scope:'站到站',manualPricingOnly:false,referenceOnly:false,notes:''}};
 return websiteAdoption('fcl_rail',checked,record);
}

export function reviewFcl({body,selected,sourceRows,saved,verify,afterReview}){
 const detail={ids:[]};
 body.dispatchEvent(new CustomEvent('read-purchase-selection',{detail}));
 const ids=detail.ids.length?detail.ids:[...selected];
 const dialog=document.createElement('dialog');
 dialog.className='adoption-preview fcl-review';
 dialog.innerHTML=`<h2>批量核实整柜站到站价</h2>
  <p data-summary></p><p data-reasons></p>
  <button type="button" class="secondary" data-all>选中无冲突项</button>
  <button type="button" class="secondary" data-clear>清空勾选</button>
  <div class="adoption-list"></div>
  <label>核实依据<input maxlength="300" placeholder="供应商、核实日期及费用确认依据"></label>
  <label><input type="checkbox" data-ack> 我已逐项核实站到站费用、配对、放箱和订舱条件，确认所选金额适用于公开报价。</label>
  <p role="status"></p>
  <footer><button type="button" class="secondary" data-close>关闭</button><button type="button" data-save disabled>保存核实结果</button></footer>`;
 const find=selector=>dialog.querySelector(selector);
 const list=find('.adoption-list'),ack=find('[data-ack]'),basis=find('[maxlength]');
 const submit=find('[data-save]'),status=find('[role=status]'),close=find('[data-close]');
 const candidates=[],reasons=new Map(),groups=new Map();
 const old=new Set([...sourceRows.values()].map(row=>row.supersedes_id).filter(Boolean));
 for(const id of ids){
  const row=sourceRows.get(id);
  const match=!row||old.has(id)?{reason:'已更新或读取不完整'}:reviewCandidate(row,saved.get(id));
  if(match.reason){reasons.set(match.reason,(reasons.get(match.reason)||0)+1);continue;}
  const {box,equipment}=match.source;
  const key=JSON.stringify([row.origin,row.destination,box,equipment]);
  const group=groups.get(key)||[];
  const input=document.createElement('input');
  input.type='checkbox';
  const entry={row,match,input,group};
  group.push(entry);
  groups.set(key,group);
  candidates.push(entry);
 }
 find('[data-summary]').textContent=(detail.ids.length?'采购表':'卖价栏')+'已选 '+ids.length+' 条 · 可核实 '+candidates.length+' 条。同线路、箱型、用箱方式每次选一条。';
 find('[data-reasons]').textContent=[...reasons].map(([reason,n])=>reason+' '+n+' 条').join('，');
 function update(reset=true){
  if(reset)ack.checked=false;
  const count=candidates.filter(c=>c.input.checked).length;
  status.textContent=ids.length?'已勾选 '+count+' 条。保存后生成新版本，官网发布需再次确认。':'请先勾选左侧采购记录。';
  if(count>500)status.textContent='每次最多核实 500 条，请减少勾选。';
  submit.disabled=!count||count>500||!ack.checked||basis.value.trim().length<2;
 }
 for(const group of groups.values())for(const {row,input,match} of group){
  const q=row.quote,label=document.createElement('label'),note=document.createElement('details');
  label.append(input,(group.length>1?'【多方案选一】':'')+row.origin+' → '+row.destination+' · '+q.container+' '+q.equipment+' · '+[detail.supplierName?.(row),q.trainType,q.service,q.via].filter(Boolean).join('/')+' · 采购 USD '+q.price+' → 卖价 USD '+match.amount+' · '+q.validFrom+' 至 '+q.validUntil);
  const title=document.createElement('summary');
  title.textContent='查看原始条件';
  note.append(title,q.notes||'无备注');
  list.append(label,note);
  input.onchange=()=>{
   if(input.checked)for(const other of group)if(other.input!==input)other.input.checked=false;
   update();
  };
 }
 find('[data-all]').onclick=()=>{for(const c of candidates)if(c.group.length===1)c.input.checked=true;update();};
 find('[data-clear]').onclick=()=>{for(const c of candidates)c.input.checked=false;update();};
 ack.onchange=basis.oninput=()=>update(false);
 close.onclick=()=>dialog.close();
 dialog.onclose=()=>dialog.remove();
 dialog.oncancel=e=>{if(close.disabled)e.preventDefault();};
 submit.onclick=async()=>{
  if(submit.disabled)return;
  const items=candidates.filter(c=>c.input.checked).map(c=>c.match.payload);
  const controls=dialog.querySelectorAll('input,button');
  controls.forEach(el=>el.disabled=true);
  status.textContent='正在保存核实记录…';
  let result;
  try{
   result=await verify(items,basis.value.trim());
   if(!Array.isArray(result)||result.length!==items.length)throw Error('返回数量异常');
  }catch(error){
   status.textContent='核实结果未确认，请刷新后核对。'+error.message;
   close.disabled=false;
   return;
  }
  try{await afterReview(result);dialog.close();}
  catch{status.textContent='已保存 '+result.length+' 条，重新读取失败，请刷新后采用。';close.disabled=false;}
 };
 document.body.append(dialog);
 update();
 dialog.showModal();
}
