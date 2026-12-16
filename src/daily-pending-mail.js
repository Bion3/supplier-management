import {cloudCount,cloudRequest,currentUser} from './cloud.js';
import {mailContactReady} from './mail-model.js';
import {installMailVerification} from './mail-verification.js';

export const pendingMailQuery='freight_contacts?select=id,company_id,channel,value,status,email_allowed,mail_send_reviewed_at,mail_dns_result&mail_dns_result=is.null&channel=eq.'+encodeURIComponent('邮箱')+'&status=eq.'+encodeURIComponent('待核实');
export function pendingMailScope(query){
 const value=String(query||'').trim().slice(0,150);
 // PostgREST uses * as an ILIKE wildcard. Disallow filter metacharacters in this simple search.
 if(/[%*\\,()"]/u.test(value))throw Error('请使用邮箱地址或域名片段搜索，不要使用通配符。');
 return pendingMailQuery+(value?'&value=ilike.'+encodeURIComponent('*'+value.replaceAll('_','\\_')+'*').replaceAll('*','%2A'):'');
}
export function installDailyPendingMail(){
 const $=id=>document.getElementById('daily-pending-'+id);
 const selected=new Set();let rows=[],page=0,size=100,total=0,query='',busy=false,epoch=0,countEpoch=0;
 const format=number=>Number(number).toLocaleString('zh-CN');
 const status=text=>{$('notice').textContent=text;};
 function render(){
  const root=$('list');root.replaceChildren();
  for(const row of rows){
   const item=document.createElement('li'),label=document.createElement('label'),box=document.createElement('input'),address=document.createElement('span'),permission=document.createElement('small');
   box.type='checkbox';box.checked=selected.has(row.id);box.onchange=()=>{box.checked?selected.add(row.id):selected.delete(row.id);syncSelection();};
   address.textContent=row.value;permission.textContent=mailContactReady(row)?'允许发送':'未允许发送';
   label.append(box,address,permission);item.append(label);root.append(item);
  }
  $('page').textContent=total?'第 '+(page+1)+' / '+Math.ceil(total/size)+' 批 · 匹配 '+format(total)+' 条':'无匹配记录';
  $('prev').disabled=busy||page<=0;$('next').disabled=busy||(page+1)*size>=total;syncSelection();
 }
 function syncSelection(){
  const box=$('select');box.checked=rows.length>0&&selected.size===rows.length;
  box.indeterminate=!!selected.size&&!box.checked;box.disabled=busy||!rows.length;
  $('verify').disabled=busy||!selected.size;
  $('selected').textContent=selected.size?'已选 '+selected.size+' 条':'请勾选本页邮箱';
 }
 async function refreshCount(){
  const id=++countEpoch,uid=currentUser()?.id;if(!uid)return;
  try{const count=await cloudCount(pendingMailQuery);if(countEpoch===id&&currentUser()?.id===uid)$('total').textContent=format(count)+' 条';}
  catch{if(countEpoch===id&&currentUser()?.id===uid)$('total').textContent='数量暂不可用';}
 }
 async function load(){
  const generation=++epoch,uid=currentUser()?.id;
  if(!uid){status('登录后查看待核实邮箱。');return;}
  busy=true;selected.clear();rows=[];total=0;status('正在读取待核实邮箱…');render();
  try{
   const scope=pendingMailScope(query),found=await cloudCount(scope);
   if(generation!==epoch||uid!==currentUser()?.id)return;
   total=found;page=Math.min(page,Math.max(0,Math.ceil(total/size)-1));
   const result=total?await cloudRequest(scope+'&order=id.asc&limit='+size+'&offset='+page*size):[];
   if(generation!==epoch||uid!==currentUser()?.id)return;
   rows=result;status(rows.length?'自动核实邮箱格式和收信域名，不改变发送许可。':'没有匹配的待核实邮箱。');
  }catch(error){if(generation===epoch)status('读取失败：'+error.message);}
  finally{if(generation===epoch){busy=false;render();}}
 }
 $('toggle').onclick=()=>{
  $('feedback').textContent='';const open=$('panel').hidden;$('panel').hidden=!open;$('toggle').setAttribute('aria-expanded',String(open));$('toggle').textContent=open?'收起待办':'打开待办';
  if(open)void load();
 };
 function apply(){$('feedback').textContent='';query=$('search').value;size=Number($('size').value)||100;page=0;void load();}
 $('filter').onclick=apply;$('search').addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();apply();}});$('size').onchange=apply;
 $('prev').onclick=()=>{if(page>0){page--;void load();}};$('next').onclick=()=>{if((page+1)*size<total){page++;void load();}};
 $('select').onchange=()=>{selected.clear();if($('select').checked)for(const row of rows)selected.add(row.id);render();};
 installMailVerification({
  buttonId:'daily-pending-verify',getEpoch:()=>epoch+':'+(currentUser()?.id||''),getContacts:()=>rows,
  getScopes:()=>[{value:'selected',label:'所选本批待核实邮箱',rows:rows.filter(row=>selected.has(row.id))}],
  notice:()=>$('feedback'),applyRows:changed=>{const map=new Map(changed.map(r=>[r.id,r]));rows=rows.map(row=>map.get(row.id)||row);},
  render:()=>{void refreshCount();void load();}
 });
 return {refreshCount};
}
