// Geographic selection only narrows the explicit CRM selection. The server
// remains the authority for lane mapping, address suppression and permission.
export function marketingScope(rows,lane='',country=''){
 return rows.filter(row=>!lane||row.lane===lane).filter(row=>!country||row.region===country);
}
export function marketingCountries(rows,lane=''){
 const counts=new Map();
 for(const row of marketingScope(rows,lane)){
  if(!row.lane||!row.region)continue;
  counts.set(row.region,(counts.get(row.region)||0)+1);
 }
 return [...counts].sort(([a],[b])=>a.localeCompare(b,'zh-CN'));
}
export function marketingBreakdown(rows){
 return ['欧洲','中亚',null].map(lane=>({lane:lane||'其他/待审核',total:rows.filter(r=>(r.lane||null)===lane).length,eligible:rows.filter(r=>(r.lane||null)===lane&&!r.reason).length}));
}
export function installMarketingImport({selected,request,user}){
 const get=name=>document.getElementById('marketing-import'+(name?'-'+name:''));
 const dialog=get(),form=get('form'),rows=get('rows'),status=get('status'),submit=get('confirm');
 const scope=get('scope'),lane=get('lane'),country=get('country'),breakdown=get('breakdown');
 let session=null;
 const valid=s=>s===session&&dialog.open&&s.user===user();
 const rpc=body=>request('rpc/freight_crm_marketing_import',{method:'POST',body:JSON.stringify(body)});
 get('close').onclick=()=>dialog.close();
 document.getElementById('logout').addEventListener('click',()=>dialog.close());
 dialog.onclose=()=>{session=null;form.reset();rows.replaceChildren();form.hidden=true;scope.hidden=true;};
 function setCountries(s){
  const previous=country.value;
  country.replaceChildren(new Option('全部国家 / 地区',''));
  for(const [name,n] of marketingCountries(s.original,lane.value))country.append(new Option(name+'（'+n+'）',name));
  if([...country.options].some(o=>o.value===previous))country.value=previous;
 }
 function render(s,preview,ids){
  s.preview=preview;s.ids=ids;
  const count=preview.rows.filter(row=>!row.reason).length;
  status.textContent='当前范围 '+ids.length+' 家 · 可导入 '+count+' 家 · 跳过 '+(ids.length-count)+' 家';
  for(const item of preview.rows){
   const li=document.createElement('li'),note=document.createElement('span');
   li.textContent=[item.company||'客户已失效',item.region,item.email].filter(Boolean).join(' · ');
   note.textContent=item.reason||item.lane+' · 待导入';
   if(item.reason)li.className='skipped';
   li.append(note);rows.append(li);
  }
  form.hidden=!count;submit.disabled=false;
  submit.textContent='已核实许可，导入 '+count+' 家';
 }
 async function narrow(s){
  if(!valid(s)||!s.original)return;
  const revision=++s.revision;
  s.preview=null;form.hidden=true;rows.replaceChildren();
  const ids=marketingScope(s.original,lane.value,country.value).map(r=>r.company_id);
  if(!ids.length){status.textContent='当前区域没有所选客户，请调整筛选。';return;}
  status.textContent='正在重新核对当前范围…';
  try{
   const preview=await rpc({p_ids:ids});
   if(!valid(s)||revision!==s.revision)return;
   render(s,preview,ids);
  }catch(error){if(valid(s)&&revision===s.revision)status.textContent=error.message;}
 }
 lane.onchange=()=>{if(session?.original){setCountries(session);void narrow(session);}};
 country.onchange=()=>{if(session?.original)void narrow(session);};
 document.getElementById('marketing-selected').onclick=async()=>{
  const s=session={ids:selected(),user:user(),revision:0,original:null};
  form.hidden=true;scope.hidden=true;rows.replaceChildren();lane.value='';country.replaceChildren(new Option('全部国家 / 地区',''));
  lane.disabled=false;country.disabled=false;
  dialog.showModal();
  if(!s.ids.length||s.ids.length>100){status.textContent='每次请选择 1–100 家客户，超过 100 家请分批导入。';return;}
  status.textContent='正在核对邮箱、近期发送记录和本周清单…';
  try{
   const preview=await rpc({p_ids:s.ids});
   if(!valid(s))return;
   s.original=preview.rows;
   breakdown.textContent=marketingBreakdown(s.original).map(r=>r.lane+' '+r.eligible+'/'+r.total).join(' · ')+'（可导入/所选）';
   scope.hidden=false;setCountries(s);render(s,preview,s.ids);
  }catch(error){if(valid(s))status.textContent=error.message;}
 };
 form.onsubmit=async event=>{
  event.preventDefault();
  const s=session;
  if(!s?.preview||!valid(s)||submit.disabled)return;
  const evidence=get('evidence').value.trim();
  if(evidence.length<4){status.textContent='请填写营销许可来源、日期和适用范围。';return;}
  submit.disabled=true;lane.disabled=true;country.disabled=true;
  status.textContent='正在导入…';
  try{
   const result=await rpc({p_ids:s.ids,p_preview:s.preview,p_evidence:evidence});
   if(!valid(s))return;
   s.preview=null;form.hidden=true;scope.hidden=true;
   rows.replaceChildren();
   status.textContent='已导入 '+result.added+' 家。请在营销计划中核对并确认开启每日发送。';
  }catch(error){
   if(valid(s)){status.textContent=error.message;submit.disabled=false;lane.disabled=false;country.disabled=false;}
  }
 };
}
