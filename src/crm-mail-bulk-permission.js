import {mailContactReady} from './mail-model.js';
import {loadScopedCompanyMail} from './mail-selected-scope.js';
const limit=200;
export function permissionCandidates(companies,contacts,blocked=new Set()){
 const names=new Map(companies.map(c=>[c.id,c.company_name])), rows=new Map();
 for(const c of contacts){
  const email=c.value?.trim().toLowerCase();
  if(c.channel!=='邮箱'||!email||!names.has(c.company_id)||email.length>254)continue;
  const previous=rows.get(email);
  if(!previous||previous.status!=='有效'&&c.status==='有效')
   rows.set(email,{id:c.id,email,status:c.status,allowed:mailContactReady(c)&&!blocked.has(email),company:names.get(c.company_id)});
 }
 return [...rows.values()].sort((a,b)=>a.company.localeCompare(b.company,'zh-CN')||a.email.localeCompare(b.email));
}
export function installCrmMailBulkPermission({request,userId,selected,onSaved}){
 const $=id=>document.getElementById(id), dialog=$('crm-mail-bulk-permission'),button=$('bulk-mail-permission'),
  summary=$('crm-mail-bulk-summary'),rowsEl=$('crm-mail-bulk-rows'),preview=$('crm-mail-bulk-preview'),
  status=$('crm-mail-bulk-status'),reason=$('crm-mail-bulk-reason'),confirm=$('crm-mail-bulk-confirm'),
  action=$('crm-mail-bulk-action'),chooseAll=$('crm-mail-bulk-all'),close=$('crm-mail-bulk-close');
 let scope=null,checked=new Set(),plan=null,busy=false,seq=0;
 function sync(){
  action.disabled=reason.disabled=chooseAll.disabled=busy||!scope?.length;
  close.disabled=busy;
  chooseAll.checked=!!scope?.length&&checked.size===scope.length;chooseAll.indeterminate=!!checked.size&&!chooseAll.checked;
  $('crm-mail-bulk-reason-label').hidden=action.value!=='stop';
  $('crm-mail-bulk-selected').textContent='已选 '+checked.size+' 个';
  preview.disabled=busy||!checked.size||checked.size>limit||action.value==='stop'&&!reason.value.trim();
  confirm.disabled=busy||!plan?.ready.length;confirm.hidden=!plan?.ready.length;
  for(const input of rowsEl.querySelectorAll('input')){input.checked=checked.has(input.value);input.disabled=busy;}
 }
 function invalidate(){plan=null;$('crm-mail-bulk-result').replaceChildren();status.textContent='';sync();}
 function showRows(list){
  rowsEl.replaceChildren();
  for(const row of list){
   const label=document.createElement('label'),box=document.createElement('input'),title=document.createElement('span');
   box.type='checkbox';box.value=row.email;title.textContent=row.email+' · '+row.company+' · '+(row.allowed?'允许发送':'未允许发送');
   box.onchange=()=>{box.checked?checked.add(row.email):checked.delete(row.email);invalidate();};
   label.append(box,title);rowsEl.append(label);
  }
 }
 button.onclick=async()=>{
  const ids=[...selected()],user=userId();if(!ids.length||!user)return;
  if(ids.length>50){$('notice').textContent='批量邮件联系每次最多选 50 家客户，请缩小选择范围。';return;}
  const stamp=++seq;scope=null;checked.clear();plan=null;busy=true;action.value='allow';reason.value='';showRows([]);invalidate();
  summary.textContent='正在读取所选客户的邮箱…';dialog.showModal();
  try{
   const data=await loadScopedCompanyMail(ids,request);
   if(stamp!==seq||user!==userId()||!dialog.open)return;
   scope=permissionCandidates(data.companies,data.contacts,data.blocked);
   summary.textContent=scope.length?'找到 '+scope.length+' 个邮箱 · 同一地址在其他档案中的记录会同步。':'所选客户没有邮箱。';
   showRows(scope);
  }catch(error){if(stamp===seq)summary.textContent='读取失败：'+error.message;}
  finally{if(stamp===seq){busy=false;sync();}}
 };
 chooseAll.onchange=()=>{checked=new Set(chooseAll.checked?scope.slice(0,limit).map(c=>c.email):[]);invalidate();if(scope.length>limit&&checked.size)status.textContent='已选前 200 个；也可逐项调整选择。';};
 action.onchange=invalidate;reason.oninput=invalidate;close.onclick=()=>dialog.close();
 dialog.addEventListener('cancel',e=>{if(busy)e.preventDefault();});
 dialog.addEventListener('close',()=>{++seq;busy=false;scope=null;checked.clear();plan=null;showRows([]);sync();});
 function showResult(result){
  const node=$('crm-mail-bulk-result');node.replaceChildren();
  for(const [email,message] of Object.entries(result.skipped)){
   const line=document.createElement('div');line.textContent=email+'：'+message;node.append(line);
  }
 }
 async function change(previewOnly){
  if(busy||!scope||!userId()||(previewOnly?preview.disabled:confirm.disabled))return;
  const stamp=seq,user=userId(),allowed=action.value==='allow';
  const emails=previewOnly?checked:new Set(plan.ready);
  const list=scope.filter(row=>emails.has(row.email)).map(({id,email})=>({id,email}));
  if(!list.length||list.length>limit)return;
  busy=true;sync();status.textContent=previewOnly?'正在核对…':'正在保存…';
  try{
   const result=await request('rpc/freight_crm_bulk_mail_permission',{method:'POST',body:JSON.stringify({p_contacts:list,p_allowed:allowed,p_reason:allowed?null:reason.value.trim(),p_preview:previewOnly})});
   if(stamp!==seq||user!==userId())return;
   if(!result||!Array.isArray(result.ready)||!result.skipped)throw Error('未取得完整结果，请刷新核对。');
   plan=previewOnly?result:null;showResult(result);
   status.textContent=previewOnly?'可更新 '+result.ready.length+' 个，跳过 '+Object.keys(result.skipped).length+' 个。':
    '已更新 '+result.changed_addresses+' 个邮箱（'+result.changed_records+' 条档案记录），未发送邮件。';
   if(!previewOnly){checked.clear();onSaved();}
  }catch(error){if(stamp===seq){plan=null;status.textContent=error.message;}}
  finally{if(stamp===seq){busy=false;sync();}}
 }
 preview.onclick=()=>void change(true);confirm.onclick=()=>void change(false);
}
