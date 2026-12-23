export function installMarketingImport({selected,request,user}){
 const get=name=>document.getElementById('marketing-import'+(name?'-'+name:''));
 const dialog=get(),form=get('form'),rows=get('rows'),status=get('status'),submit=get('confirm');
 let session=null;
 const valid=s=>s===session&&dialog.open&&s.user===user();
 const rpc=body=>request('rpc/freight_crm_marketing_import',{method:'POST',body:JSON.stringify(body)});
 get('close').onclick=()=>dialog.close();
 document.getElementById('logout').addEventListener('click',()=>dialog.close());
 dialog.onclose=()=>{session=null;form.reset();rows.replaceChildren();form.hidden=true;};
 document.getElementById('marketing-selected').onclick=async()=>{
  const s=session={ids:selected(),user:user()};
  form.hidden=true;
  rows.replaceChildren();
  dialog.showModal();
  if(!s.ids.length||s.ids.length>100){
   status.textContent='每次请选择 1–100 家客户，超过 100 家请分批导入。';
   return;
  }
  status.textContent='正在核对邮箱、近期发送记录和本周清单…';
  try{
   const preview=await rpc({p_ids:s.ids});
   if(!valid(s))return;
   s.preview=preview;
   const count=preview.rows.filter(row=>!row.reason).length;
   status.textContent='已选 '+s.ids.length+' 家 · 可导入 '+count+' 家 · 跳过 '+(s.ids.length-count)+' 家';
   for(const item of preview.rows){
    const li=document.createElement('li'),note=document.createElement('span');
    li.textContent=[item.company||'客户已失效',item.region,item.email].filter(Boolean).join(' · ');
    note.textContent=item.reason||item.lane+' · 待导入';
    if(item.reason)li.className='skipped';
    li.append(note);
    rows.append(li);
   }
   form.hidden=!count;
   submit.disabled=false;
   submit.textContent='已核实许可，导入 '+count+' 家';
  }catch(error){if(valid(s))status.textContent=error.message;}
 };
 form.onsubmit=async event=>{
  event.preventDefault();
  const s=session;
  if(!s?.preview||!valid(s)||submit.disabled)return;
  const evidence=get('evidence').value.trim();
  if(evidence.length<4){status.textContent='请填写营销许可来源、日期和适用范围。';return;}
  submit.disabled=true;
  status.textContent='正在导入…';
  try{
   const result=await rpc({p_ids:s.ids,p_preview:s.preview,p_evidence:evidence});
   if(!valid(s))return;
   form.hidden=true;
   rows.replaceChildren();
   status.textContent='已导入 '+result.added+' 家。请在营销计划中核对并确认开启每日发送。';
  }catch(error){
   if(valid(s)){status.textContent=error.message;submit.disabled=false;}
  }
 };
}
