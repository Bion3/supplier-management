// Keep request sizes bounded even when every draft contains rich content.
const batchSize=50;
const table='freight_mail_messages';
const columns='id,status,created_at,scheduled_at,sent_at,message_id,error,reply_status,delivery_status';
const saveError='部分草稿未确认保存，请在当前窗口重试；已保存草稿不会重复创建。';

export function createDraftSavePlan(rows,ownerId,newId=()=>crypto.randomUUID()){
 if(!ownerId)throw Error('请先登录。');
 const batchId=rows.length>1?crypto.randomUUID():null;
 return rows.map(({company_id,contact_id,supplier_id,recipient,purpose,subject,body})=>({
  id:newId(),company_id:company_id??null,contact_id:contact_id??null,...(supplier_id?{supplier_id}:{}),recipient,purpose,subject,body,
  status:'draft',owner_id:ownerId,draft_batch_id:batchId
 }));
}

export async function persistDraftBatches({plan,saved,request,active=()=>true,onBatch=()=>{}}){
 const check=()=>{if(!active())throw Error('页面或账号已变化，请到草稿列表核对。');};
 for(let offset=saved.length;offset<plan.length;offset+=batchSize){
  check();
  const batch=plan.slice(offset,offset+batchSize);
  // IDs were generated once for this preview. If the response is lost after
  // commit, retrying this batch neither overwrites nor creates duplicate rows.
  let rows=await request(table+'?on_conflict=id&select='+columns,{
   method:'POST',headers:{Prefer:'resolution=ignore-duplicates,return=representation'},body:JSON.stringify(batch)
  });
  check();
  const ids=batch.map(row=>row.id);
  const verified=(result)=>Array.isArray(result)&&result.length===ids.length&&new Set(result.map(row=>row.id)).size===ids.length&&ids.every(id=>result.some(row=>row.id===id));
  if(!verified(rows)){
   rows=await request(table+'?id=in.('+ids.join(',')+')&owner_id=eq.'+encodeURIComponent(batch[0].owner_id)+'&select='+columns);
   check();
  }
  if(!verified(rows))throw Error(saveError);
  // Do not continue to the send step if another tab already submitted one.
  if(rows.some(row=>row.status!=='draft'))throw Error('本批已有邮件不是草稿，请到发送任务核对，避免重复提交。');
  const byId=new Map(rows.map(row=>[row.id,row]));
  const confirmed=batch.map(row=>({...row,...byId.get(row.id)}));
  saved.push(...confirmed);
  onBatch(confirmed,saved.length);
 }
 return saved;
}
