import {currentUser,workspaceToken} from './cloud.js';
import {openTask} from './workspace-model.js';
import {inlineSelectionKey,validateCompanyIds} from './mail-selected-scope.js';

const $=id=>document.getElementById(id);
let child=null,key=null;
function discardFrame(){
 if(key)sessionStorage.removeItem(key);
 key=null;
 child?.remove();
 child=null;
}
function closeInline(){
 let state;
 try{state=child?.contentWindow.crmMailDialogState?.();}catch{}
 if(state?.busy){$('crm-mail-dialog-status').textContent='正在保存或提交，请等操作结束再关闭。';return;}
 if(state?.dirty&&!window.confirm('邮件内容还没保存。确定关闭？'))return;
 $('crm-inline-mail').close();
}

export function openCrmInlineMail(rawIds){
 const userId=currentUser()?.id;
 if(!userId)throw Error('请先登录。');
 const ids=validateCompanyIds(rawIds);
 if(ids.length>1000)throw Error('请缩小筛选结果。本窗口每次核对最多 1000 家客户。');
 const dialog=$('crm-inline-mail');
 if(dialog.open)return;
 discardFrame();
 const nonce=crypto.randomUUID(),storageKey=inlineSelectionKey(nonce);
 sessionStorage.setItem(storageKey,JSON.stringify({userId,companyIds:ids,createdAt:Date.now()}));
 key=storageKey;
 // The nested composer uses the same token refresh and task routing as CRM.
 window.eurasiagoWorkspace={token:workspaceToken,open:openTask};
 const frame=document.createElement('iframe');child=frame;frame.title='选中客户的邮件编辑器';
 frame.src='/mail.html?crm_inline='+encodeURIComponent(nonce);
 $('crm-mail-dialog-status').textContent='正在打开 '+ids.length+' 家已选客户…';
 frame.addEventListener('load',()=>{
  if(frame!==child)return;
  try{
   if(frame.contentWindow.location.pathname==='/login.html'){
    discardFrame();$('crm-mail-dialog-status').textContent='登录已过期，请重新登录系统再写邮件。';return;
   }
  }catch{return;}
  $('crm-mail-dialog-status').textContent='';
 });
 $('crm-mail-dialog-frame').replaceChildren(frame);
 dialog.showModal();
}
export function installCrmInlineMail(){
 const dialog=$('crm-inline-mail');
 $('close-crm-inline-mail').onclick=closeInline;
 dialog.addEventListener('cancel',e=>{e.preventDefault();closeInline();});
 dialog.addEventListener('close',discardFrame);
}
