import {planTableAdoption} from './table-sale-adoption.js';

export function previewAdoption({kind,body,selected,sourceRows,saved,publish,message}){
 const detail={ids:[]};
 body.dispatchEvent(new CustomEvent('read-purchase-selection',{detail}));
 const dialog=document.createElement('dialog');
 dialog.className='adoption-preview';
 dialog.setAttribute('aria-labelledby','adoption-title');
 dialog.innerHTML=`<h2 id="adoption-title">官网卖价核对</h2>
  <label>采用范围 <select></select></label>
  <p role="status"></p><div class="adoption-list"></div>
  <footer><button type="button" class="secondary">关闭</button><button type="button" data-publish>确认采用</button></footer>`;
 const scope=dialog.querySelector('select'),status=dialog.querySelector('[role=status]');
 const list=dialog.querySelector('.adoption-list'),submit=dialog.querySelector('[data-publish]');
 const close=dialog.querySelector('.secondary');
 const choices=[['卖价栏勾选',[...selected]],['采购表勾选（跨页）',detail.ids]];
 for(const [label,ids] of choices)scope.add(new Option(label+' · '+ids.length+' 条'));
 scope.selectedIndex=kind==='fcl_rail'&&detail.ids.length?1:selected.size?0:1;
 let plan;
 function line(value){
  const item=document.createElement('p');
  item.textContent=value;
  list.append(item);
 }
 function render(){
  const ids=choices[scope.selectedIndex][1];
  const rows=ids.map(id=>sourceRows.get(id)).filter(Boolean);
  plan=planTableAdoption(kind,rows,row=>saved.get(row.id));
  list.replaceChildren();
  const count=plan.adopt.length;
  const missing=ids.length-rows.length;
  status.textContent=ids.length?'已选 '+ids.length+' 条，可采用 '+count+' 条，跳过 '+(ids.length-count)+' 条':'请先勾选采购记录或卖价。';
  submit.disabled=!count||count>500||missing>0;
  submit.textContent='确认采用 '+count+' 条';
  if(missing)line('有 '+missing+' 条记录未加载，请刷新后重新选择。');
  if(count>500)line('每次最多采用 500 条，请缩小筛选范围。');
  const reasons=new Map();
  for(const item of plan.skip)reasons.set(item.reason,(reasons.get(item.reason)||0)+1);
  for(const [reason,n] of reasons)line(reason+' · '+n+' 条');
  if(plan.skip.length)line('请在采购表核对状态、有效期和费用。'+(kind==='fcl_rail'?'仅支持美元整柜站到站价。':'请核实拼箱计费条件。')+'');
  if(count)line('以下为拟发布的站到站卖价，生效日期前不展示。');
  for(const {row,source,amount} of plan.adopt){
   const unit=source.box?source.box+' '+source.equipment:'计费方，最低 USD '+source.minimumCost+'，票费 USD '+source.ticketCost;
   line(row.origin+' → '+row.destination+(source.box?' · '+(row.quote.trainType||'整柜')+(source.indicative?'（参考价，附加费和订舱条件待确认）':''):'')+' · USD '+amount+' / '+unit+' · '+source.from+' 至 '+source.until);
  }
  if(plan.skip.length){
   const skipped=document.createElement('details');
   const title=document.createElement('summary');
   title.textContent='查看跳过明细（'+plan.skip.length+' 条）';
   skipped.append(title);
   for(const {row,reason} of plan.skip){
    const item=document.createElement('p');
    item.textContent=row.origin+' → '+row.destination+' · '+reason;
    skipped.append(item);
   }
   list.append(skipped);
  }
 }
 scope.onchange=render;
 close.onclick=()=>dialog.close();
 dialog.oncancel=event=>{if(close.disabled)event.preventDefault();};
 dialog.onclose=()=>dialog.remove();
 submit.onclick=async()=>{
  if(submit.disabled)return;
  submit.disabled=scope.disabled=close.disabled=true;
  status.textContent='正在同步官网，请稍候…';
  try{status.textContent=await publish(plan);}
  catch(error){status.textContent='同步结果未确认，请刷新核对。'+error.message;}
  finally{
   message(status.textContent);
   close.disabled=false;
   submit.hidden=true;
   close.focus();
  }
 };
 document.body.append(dialog);
 render();
 dialog.showModal();
}
