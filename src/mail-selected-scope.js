export function inlineSelectionKey(value){
 return /^[a-f0-9-]{36}$/i.test(value||'')?'crm-inline-mail:'+value:null;
}
export function validateCompanyIds(ids){
 if(!Array.isArray(ids)||!ids.length||ids.some(id=>typeof id!=='string'||!/^[-\w:.]{1,150}$/.test(id)))throw Error('请重新选择有效客户。');
 return [...new Set(ids)];
}
export function readInlineSelection(value,storage,userId,now=Date.now()){
 const key=inlineSelectionKey(value);
 if(!key||!userId)return null;
 try{
  const data=JSON.parse(storage.getItem(key)||'null');
  if(!data||data.userId!==userId||!Number.isFinite(data.createdAt)||data.createdAt>now||now-data.createdAt>30*60000)return null;
  const ids=validateCompanyIds(data.companyIds);
  return ids.length<=1000?ids:null;
 }catch{return null;}
}
export async function loadScopedCompanyMail(rawIds,request,{signal,batchSize=50}={}){
 const ids=validateCompanyIds(rawIds);
 if(ids.length>1000)throw Error('请缩小筛选结果，每次最多核对1000家。');
 const companies=[],contacts=[],blocked=new Set(),signals=new Map();
 for(let i=0;i<ids.length;i+=batchSize){
  signal?.throwIfAborted();
  const scope=ids.slice(i,i+batchSize),batchIds=new Set(scope);
  let page;
  try{page=await request('rpc/freight_crm_selected_mail',{method:'POST',signal,body:JSON.stringify({p_company_ids:scope})});}
  catch(e){if(['PGRST202','42883'].includes(e.code))throw Error('原地写邮件接口尚未启用，未读取全量客户。');throw e;}
  if(!page||!Array.isArray(page.companies)||!Array.isArray(page.contacts)||!Array.isArray(page.blocked)||!Array.isArray(page.states)
   ||page.companies.some(c=>!batchIds.has(c.id))||page.contacts.some(c=>!batchIds.has(c.company_id)))throw Error('收件人核对结果不完整，请重试。');
  companies.push(...page.companies);contacts.push(...page.contacts);
  for(const email of page.blocked)blocked.add(email);
  for(const s of page.states){
   if(s.in_progress)signals.set('active:'+s.email,{id:'active:'+s.email,recipient:s.email,status:'unknown'});
   for(const [key,time,purpose] of [['sent',s.non_test_sent,'开发客户'],['test',s.test_sent,'测试']]){
    if(time)signals.set(key+':'+s.email,{id:key+':'+s.email,recipient:s.email,status:'sent',purpose,sent_at:time});
   }
  }
 }
 return {companies,contacts,blocked,messages:[...signals.values()]};
}
