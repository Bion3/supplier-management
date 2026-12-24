// Only fetch bodies for Feishu delivery notifications outside the primary inbox.
// This cursor is separate from the mailbox backfill and bounded by the worker deadline.
export async function collectNotices({mail,seen,remaining,save}){
 const reports=[];
 const daemon='mailer-daemon@feishu.cn';
 const from=m=>m?.head_from?.mail_address?.trim().toLowerCase();
 let token='',pages=0,checked=0;
 try{
  for(;pages<3&&remaining()>26000;pages++){
   const params=new URLSearchParams({page_size:'20'});
   if(token)params.set('page_token',token);
   const list=await mail('messages?'+params);
   if(!Array.isArray(list.items))throw Error('Invalid notification list');
   for(const item of list.items){
    const id=typeof item==='string'?item:item?.message_id;
    if(!id||seen.has(id))continue;
    if(remaining()<24000)break;
    seen.add(id);
    const path='messages/'+encodeURIComponent(id);
    const {message:m}=await mail(path+'?format=metadata');
    checked++;
    if(from(m)!==daemon||m.message_id!==id)continue;
    const {message:full}=await mail(path+'?format=plain_text_full');
    if(full?.message_id===id&&from(full)===daemon)reports.push(full);
   }
   if(!list.has_more||!list.page_token||list.page_token===token)break;
   token=list.page_token;
  }
 }finally{
  if(reports.length)await save(reports);
 }
 return {checked,notices:reports.length};
}
