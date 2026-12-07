// Resume from the last confirmed id after a transient database timeout.
export async function loadMailDirectory(kind,request,{pageSize=1000,minPageSize=125,signal,after='',onProgress}={}){
 const rows=[];
 let size=pageSize;
 for(;;){
  signal?.throwIfAborted();
  let batch;
  try{
   batch=await request(`rpc/freight_mail_${kind}_after`,{method:'POST',signal,body:JSON.stringify({p_after:rows.at(-1)?.id||after,p_limit:size})});
  }catch(error){
   signal?.throwIfAborted();
   if(/statement timeout|timed? out/i.test(error.message||'')&&size>minPageSize){size=Math.max(minPageSize,Math.floor(size/2));continue;}
   throw Error(`第 ${Math.floor(rows.length/pageSize)+1} 页：${error.message}`);
  }
  rows.push(...batch);onProgress?.(rows.length);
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

// v2 responds with a scalar object so the API row cap does not truncate its
// underlying pages. Both versions use the same cursor, order and permissions.
export async function loadBatchedMailDirectory(kind,request,{signal,onProgress}={}){
 const rows=[];
 let pages=4;
 for(;;){
  signal?.throwIfAborted();
  const after=rows.at(-1)?.id||'';
  let batch;
  try{
   batch=await request('rpc/freight_mail_directory_batch',{method:'POST',signal,body:JSON.stringify({p_kind:kind,p_after:after,p_pages:pages})});
  }catch(error){
   signal?.throwIfAborted();
   if(/statement timeout|timed? out/i.test(error.message||'')&&pages>1){pages=Math.floor(pages/2);continue;}
   if(['PGRST202','42883'].includes(error.code)||/could not find the function.*freight_mail_directory_batch/i.test(error.message||'')){
    const legacy=await loadMailDirectory(kind,request,{signal,after,onProgress:count=>onProgress?.(rows.length+count)});
    return rows.concat(legacy);
   }
   throw error;
  }
  if(!Array.isArray(batch?.rows)||typeof batch.done!=='boolean'||!batch.done&&(!batch.rows.length||batch.rows.at(-1)?.id===after))throw Error('客户目录分页返回异常，请刷新重试。');
  rows.push(...batch.rows);onProgress?.(rows.length);
  if(batch.done)return rows;
 }
}
