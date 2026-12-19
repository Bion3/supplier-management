import {currentUser,workspaceToken} from './cloud.js';
import {parseSupplierIds,supplierScopeKey,supplierBatchLimit} from './supplier-mail.js';
const $=id=>document.getElementById(id);
let frame,key,opener;
const selection=new Set();
export function supplierMailSelected(id){return selection.has(id);}
export function setSupplierMailSelected(id,checked){
 if(checked&&!selection.has(id)&&selection.size>=supplierBatchLimit)throw Error('本批最多选 '+supplierBatchLimit+' 家供应商。');
 if(checked)selection.add(id);else selection.delete(id);
}
function discard(){
 if(key)sessionStorage.removeItem(key);
 key=null;frame?.remove();frame=null;
}
function close(){
 let state;
 try{state=frame?.contentWindow.crmMailDialogState?.();}catch{}
 if(state?.busy){$('supplier-mail-status').textContent='正在保存或提交，请等操作完成。';return;}
 if(state?.dirty&&!window.confirm('有未保存的邮件内容，确定关闭吗？'))return;
 $('supplier-mail-dialog').close();
}
export function openSupplierInlineMail(rawIds=[...selection]){
 const ids=parseSupplierIds(rawIds),userId=currentUser()?.id,dialog=$('supplier-mail-dialog');
 if(!userId)throw Error('请先登录。');
 if(dialog.open)return;
 discard();opener=document.activeElement;
 const nonce=crypto.randomUUID();key=supplierScopeKey(nonce);
 sessionStorage.setItem(key,JSON.stringify({userId,ids,createdAt:Date.now()}));
 // Share the parent's authenticated session refresh, never credentials in URL.
 window.eurasiagoWorkspace={token:workspaceToken,open:()=>false};
 frame=document.createElement('iframe');frame.title='供应商邮件编辑器';
 frame.src='/mail.html?supplier_inline='+encodeURIComponent(nonce);
 $('supplier-mail-status').textContent='正在打开 '+ids.length+' 家供应商的邮件…';
 const active=frame;frame.addEventListener('load',()=>{
  if(frame!==active)return;
  try{if(active.contentWindow.location.pathname==='/login.html'){
   discard();$('supplier-mail-status').textContent='登录已过期，请重新登录后再写邮件。';return;
  }}catch{}
  $('supplier-mail-status').textContent='';
 });
 $('supplier-mail-frame').replaceChildren(frame);dialog.showModal();
}
export function clearSupplierMailSelection(){selection.clear();}
export function updateSupplierMailBar(pageIds){
 const visible=pageIds.filter(id=>selection.has(id)).length;
 $('supplier-mail-selected').textContent='已选 '+selection.size+' 家';
 $('supplier-mail-write').disabled=!selection.size;$('supplier-mail-clear').disabled=!selection.size;
 $('supplier-mail-page').disabled=!pageIds.length;
 $('supplier-mail-page').checked=!!pageIds.length&&visible===pageIds.length;
 $('supplier-mail-page').indeterminate=visible>0&&visible<pageIds.length;
}
export function installSupplierInlineMail(render,pageIds){
 const dialog=$('supplier-mail-dialog');
 $('supplier-mail-close').onclick=close;
 dialog.addEventListener('cancel',e=>{e.preventDefault();close();});
 dialog.addEventListener('close',()=>{discard();opener?.focus();opener=null;});
 $('supplier-mail-write').onclick=()=>{try{openSupplierInlineMail();}catch(error){$('notice').textContent=error.message;}};
 $('supplier-mail-clear').onclick=()=>{clearSupplierMailSelection();render();};
 $('supplier-mail-page').onchange=e=>{
  const ids=pageIds();
  if(e.target.checked){
   let limited=false;
   for(const id of ids){try{setSupplierMailSelected(id,true);}catch{limited=true;break;}}
   if(limited)$('notice').textContent='每批最多 '+supplierBatchLimit+' 家；已选满，可分批处理。';
  }else for(const id of ids)setSupplierMailSelected(id,false);
  render();
 };
}
