// Resume from the last confirmed id after a transient database timeout.
export async function loadMailDirectory(kind,request,{pageSize=1000,minPageSize=125,signal}={}){
 const rows=[];
 let size=pageSize;
 for(;;){
  signal?.throwIfAborted();
  let batch;
  try{
   batch=await request(`rpc/freight_mail_${kind}_after`,{method:'POST',signal,body:JSON.stringify({p_after:rows.at(-1)?.id||'',p_limit:size})});
  }catch(error){
   signal?.throwIfAborted();
   if(/statement timeout|timed? out/i.test(error.message||'')&&size>minPageSize){size=Math.max(minPageSize,Math.floor(size/2));continue;}
   throw Error(`第 ${Math.floor(rows.length/pageSize)+1} 页：${error.message}`);
  }
  rows.push(...batch);
  if(batch.length<size)return rows;
 }
}

// Read only the selected companies and their email contacts for the initial handoff view.
// The full directory still supplies all duplicate, suppression and send-history checks.
export async function loadSelectedMailDirectory(companyIds,request,{signal,batchSize=40,pageSize=500}={}){
 const ids=[...new Set(companyIds)];
 if(!ids.length||ids.some(id=>typeof id!=='string'||!/^[-\w:.]{1,150}$/.test(id)))throw Error('客户编号无效，请重新选择。');
 const companies=[],contacts=[];
 async function fetchRows(table,columns,key,filter,extra=''){
  const rows=[];
  for(let offset=0;;offset+=pageSize){
   signal?.throwIfAborted();
   const batch=await request(`${table}?select=${columns}&${key}=in.${filter}${extra}&order=id.asc&limit=${pageSize}&offset=${offset}`,{signal});
   rows.push(...batch);
   if(batch.length<pageSize)return rows;
  }
 }
 for(let i=0;i<ids.length;i+=batchSize){
  const filter=encodeURIComponent('('+ids.slice(i,i+batchSize).map(id=>'"'+id+'"').join(',')+')');
  const [co,ct]=await Promise.all([
   fetchRows('freight_companies','id,company_name','id',filter),
   fetchRows('freight_contacts','id,company_id,value','company_id',filter,'&channel=eq.'+encodeURIComponent('邮箱')),
  ]);
  companies.push(...co);contacts.push(...ct);
 }
 return {companies,contacts};
}
