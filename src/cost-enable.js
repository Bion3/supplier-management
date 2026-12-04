import {loadMonthlyPrices} from './monthly-price-source.js';
import {activationIssue} from './monthly-price-model.js';
import {installCostGaps} from './cost-gaps.js';
import {cloudRequest} from './cloud.js';
import {latestCosts,enableCost} from './cost-enable-model.js';
export function installCostEnable({kind,table,getRows,getFiltered,getSelected=()=>[],reload,buttonId}){
 const gaps=kind==='delivery'?{refresh(){}}:installCostGaps({kind,table,getRows,getFiltered,reload});
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const button=buttonId?document.getElementById(buttonId):document.createElement('button');button.type='button';button.className='secondary';button.textContent='批量启用';
 if(!buttonId){const heading=document.querySelector('#workspace .heading');let actions=heading.lastElementChild;if(actions.tagName!=='DIV'){const box=document.createElement('div');actions.before(box);box.append(actions);actions=box;}actions.append(button);}
 const dialog=document.createElement('dialog');dialog.className='supplier-quote-dialog';dialog.style.cssText='width:min(660px,94vw);max-height:85vh;overflow:auto';document.body.append(dialog);let busy=false,snapshot=[],chosen=[];
 const selectedIds=()=>new Set(getSelected());
 function refresh(){gaps.refresh();const ids=selectedIds(),filtered=new Set(getFiltered().map(r=>r.id));button.disabled=busy||!latestCosts(getRows()).some(r=>r.status==='draft'&&(ids.size?ids.has(r.id):filtered.has(r.id)));}
 function report(prepared,completed=false){const grouped=new Map();for(const r of prepared.skipped){const reason=r.reason; if(!grouped.has(reason))grouped.set(reason,[]);grouped.get(reason).push(r);}return (completed?'':`<div style="background:#e8f6f2;padding:18px;border-radius:10px;margin:16px 0"><strong style="font-size:28px">${prepared.ready.length}</strong> 条可启用 <span style="float:right">${prepared.skipped.length} 条跳过</span></div><small>启用后无需二次审核。内部测算按线路和费用采用；官网参考价由独立规则校验。</small>`)+[...grouped].map(([reason,rs])=>`<details style="margin-top:10px"><summary>${esc(reason)} · ${rs.length} 条</summary><div style="max-height:160px;overflow:auto;font-size:13px;padding:10px">${rs.map(r=>`<div>${esc(r.origin)} → ${esc(r.destination)}</div>`).join('')}</div></details>`).join('');}

 button.onclick=()=>{if(busy)return;const ids=selectedIds(),current=latestCosts(getRows());snapshot=current;chosen=current.filter(r=>ids.has(r.id)).map(r=>r.id);const filtered=getFiltered().map(r=>r.id);dialog.innerHTML=`<form><div class="dialog-heading"><h2>批量启用成本</h2><button type="button" data-close class="secondary">关闭</button></div><label>维护月份<input type="month" name="month" required></label><label>启用范围<select name="scope"><option value="selected" ${!chosen.length?'disabled':''}>已勾选 ${chosen.length} 条</option><option value="filtered">全部筛选结果 ${filtered.length} 条（跨页）</option></select></label><div data-preview></div><p role="alert" data-error></p><footer><button type="submit">确认批量启用</button></footer></form>`;
  const form=dialog.querySelector('form'),scope=form.elements.scope,submit=form.querySelector('[type=submit]');scope.value=chosen.length?'selected':'filtered';const idsForScope=()=>scope.value==='selected'?chosen:filtered;
  const month=form.elements.month;
  month.value=new Date(Date.now()+8*3600000).toISOString().slice(0,7);
  let epoch=0;
  function prepare(monthly,rows,ids){
   const index=new Map();
   for(const item of monthly)for(const row of item.versions)index.set(row.id,{item,row});
   const available=new Map(rows.map(r=>[r.id,r]));
   const ready=[],skipped=[];
   for(const id of ids){
    const original=available.get(id),entry=index.get(id);
    try{
     if(!original)throw Error('原价已更新');
     if(original.status!=='draft')throw Error(original.status==='confirmed'?'已有启用价':'已停用');
     const issue=activationIssue(entry?.item,entry?.row);
     if(issue)throw Error(issue);
     ready.push(enableCost(original,kind));
    }catch(error){skipped.push({origin:original?.origin||'',destination:original?.destination||'',reason:error.message});}
   }
   return {ready,skipped};
  }
  const preview=async()=>{
   const seq=++epoch;submit.disabled=true;
   const output=form.querySelector('[data-preview]');output.textContent='正在核对月份和版本…';
   try{
    if(!month.value)throw Error('请选择维护月份');
    const prepared=prepare(await loadMonthlyPrices(month.value),snapshot,idsForScope());
    if(seq!==epoch)return;
    output.innerHTML=report(prepared);submit.disabled=!prepared.ready.length;
    submit.textContent='启用 '+prepared.ready.length+' 条';
   }catch(error){if(seq===epoch)output.textContent=error.message;}
  };
  scope.onchange=month.onchange=preview;preview();form.querySelector('[data-close]').onclick=()=>dialog.close();
  form.onsubmit=async event=>{event.preventDefault();if(busy||submit.disabled)return;busy=true;submit.disabled=true;button.disabled=true;scope.disabled=month.disabled=true;let savedCount=0;try{
   const ids=idsForScope();await reload();
   const prepared=prepare(await loadMonthlyPrices(month.value),latestCosts(getRows()),ids);
   if(!prepared.ready.length){form.querySelector('[data-preview]').innerHTML=report(prepared);throw Error('没有可启用记录');}
   for(let i=0;i<prepared.ready.length;i+=50){
    const chunk=prepared.ready.slice(i,i+50);
    const saved=await cloudRequest('rpc/freight_monthly_price_commit',{method:'POST',body:JSON.stringify({p_table:table,p_rows:chunk})});
    if(saved!==chunk.length)throw Error('保存数量异常，请刷新核对');
    savedCount+=saved;
   }
   await reload();form.querySelector('[data-preview]').innerHTML=`<p>已启用 <strong>${savedCount}</strong> 条；跳过 ${prepared.skipped.length} 条。</p>`+report({ready:[],skipped:prepared.skipped},true);submit.hidden=true;scope.disabled=true;document.getElementById('notice').textContent=`已批量启用 ${savedCount} 条成本（符合条件即可用于内部测算）${prepared.skipped.length?'，跳过 '+prepared.skipped.length+' 条（详情见弹窗）':''}。`;
  }catch(error){form.querySelector('[data-error]').textContent=(savedCount?'已保存 '+savedCount+' 条。':'')+error.message;try{await reload();}catch{}submit.hidden=true;}finally{busy=false;refresh();}};dialog.showModal();
 };
 document.addEventListener('input',()=>queueMicrotask(refresh));document.addEventListener('change',()=>queueMicrotask(refresh));
 return {refresh};
}

