import {appRequest} from './cloud.js';

export function pendingVerificationRows(rows){
 return [...new Map(rows.filter(c=>c.channel==='邮箱'&&c.status!=='失效'&&c.mail_dns_result==null&&typeof c.value==='string').map(c=>[c.id,c])).values()];
}
export function verificationRequests(rows){
 const requests=[];
 let batch=[];
 const encode=contacts=>JSON.stringify({action:'verify-contacts',contacts});
 const bytes=new TextEncoder();
 for(const {id,value} of rows){
  const entry={id,value};
  if(batch.length===25||batch.length&&bytes.encode(encode([...batch,entry])).length>9500){
   requests.push({count:batch.length,body:encode(batch)});batch=[];
  }
  batch.push(entry);
 }
 if(batch.length)requests.push({count:batch.length,body:encode(batch)});
 return requests;
}
export const MAIL_VERIFICATION_LIMIT=300;
export function installMailVerification(ctx){
 const $=id=>document.getElementById(id),dialog=document.createElement('dialog');dialog.id='mail-verification-dialog';dialog.setAttribute('aria-labelledby','verification-title');
 dialog.innerHTML='<div id="mail-verification-form"><div class="dialog-heading"><h2 id="verification-title">批量核实邮箱</h2><button id="verification-close" class="secondary" type="button">关闭</button></div><label>处理范围<select id="verification-scope"></select></label><p id="verification-summary"></p><button id="verification-auto" type="button">自动核实</button><p id="verification-auto-summary" role="status"></p><ul id="verification-auto-results" hidden></ul><p class="footnote">检查格式和收信域名，不发测试邮件。结果仅用于清洗数据，不改变发送许可。</p></div>';
 document.body.append(dialog);let scopes=[],busy=false;
 function rows(){
  const byId=new Map(ctx.getContacts().map(c=>[c.id,c]));
  return pendingVerificationRows((scopes.find(s=>s.value===$('verification-scope').value)?.rows||[]).map(c=>byId.get(c.id)).filter(Boolean));
 }
 function preview(){
  const pending=rows();
  $('verification-summary').textContent=pending.length?'待核实 '+pending.length+' 条'+(pending.length>MAIL_VERIFICATION_LIMIT?'（本轮最多 '+MAIL_VERIFICATION_LIMIT+' 条）':''):'没有待核实的邮箱';
  $('verification-auto').disabled=busy||!pending.length;
 }
 function resetResults(){$('verification-auto-summary').textContent='';$('verification-auto-results').replaceChildren();$('verification-auto-results').hidden=true;}
 async function open(mode){
  if(busy)return;busy=true;
  try{await ctx.prepare?.(mode);}catch(e){(ctx.notice?.()||$('notice')).textContent=e.message;return;}finally{busy=false;}
  scopes=ctx.getScopes(mode).map(s=>({...s,rows:pendingVerificationRows(s.rows)}));
  $('verification-scope').replaceChildren();for(const scope of scopes)$('verification-scope').append(new Option(scope.label+'（'+scope.rows.length+'条）',scope.value));
  const initial=scopes.find(s=>s.value==='selected'&&s.rows.length)||scopes.find(s=>s.value==='group')||scopes.find(s=>s.value==='filtered')||scopes[0];
  resetResults();$('verification-scope').value=initial?.value||'';preview();dialog.showModal();
 }
 $(ctx.buttonId).addEventListener('click',()=>void open());
 for(const [id,mode] of Object.entries(ctx.extraButtons||{}))$(id).addEventListener('click',()=>void open(mode));
 $('verification-scope').addEventListener('change',()=>{resetResults();preview();});
 $('verification-close').addEventListener('click',()=>{if(!busy)dialog.close();});dialog.addEventListener('cancel',e=>{if(busy)e.preventDefault();});
 $('verification-auto').onclick=async()=>{
  const pending=rows().slice(0,MAIL_VERIFICATION_LIMIT);if(busy||!pending.length)return;
  const epoch=ctx.getEpoch(),controls=[...dialog.querySelectorAll('button,select')],counts={passed:0,invalid:0,retry:0,changed:0,skipped:0};
  let done=0,listed=0,saved=0,error='';
  const summary=()=>'已处理 '+done+' / '+pending.length+' 条：通过 '+counts.passed+'，格式或域名异常 '+counts.invalid+'，待重试或资料变化 '+(counts.retry+counts.changed+counts.skipped)+'。';
  busy=true;controls.forEach(c=>c.disabled=true);resetResults();
  try{for(const batch of verificationRequests(pending)){
   if(epoch!==ctx.getEpoch())return;
   $('verification-auto-summary').textContent='正在核实 '+done+' / '+pending.length+' 条…';
   const {results}=await appRequest('/api/mail',{method:'POST',body:batch.body});
   if(epoch!==ctx.getEpoch())return;
   if(!Array.isArray(results)||results.length!==batch.count)throw Error('服务器返回不完整，请刷新后重试。');
   const changed=results.flatMap(r=>r.row?[r.row]:[]);
   if(changed.length){saved+=changed.length;ctx.applyRows(changed);}
   for(const row of results){
    done++;counts[row.state]++;
    if(row.state!=='passed'&&listed<25){
     listed++;const li=document.createElement('li');li.textContent=row.email+'：'+row.reason;
     $('verification-auto-results').append(li);$('verification-auto-results').hidden=false;
    }
   }
  }}catch(e){error=e.message;}
  finally{
   busy=false;controls.forEach(c=>c.disabled=false);
   if(epoch===ctx.getEpoch()){$('verification-auto-summary').textContent=summary()+(error?' '+error:'');preview();if(saved)ctx.render();}
  }
 };
 $('logout')?.addEventListener('click',()=>{dialog.close();resetResults();scopes=[];});
 return {open};
}
