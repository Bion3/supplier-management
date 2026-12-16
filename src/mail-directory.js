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

// Read only the requested Beijing date. Supabase checks normalized addresses
// across companies, and no error falls back to a full directory scan.
export async function loadNewCustomerDirectory(day,request,{signal}={}){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||day.startsWith('0000'))throw Error('请选择有效的客户建档日期。');
 const calendar=Date.parse(day+'T00:00:00Z');
 if(!Number.isFinite(calendar)||new Date(calendar).toISOString().slice(0,10)!==day)throw Error('请选择有效的客户建档日期。');
 const companies=[],contacts=[],seen=new Set();let after='',scanned=0;
 for(;;){
  signal?.throwIfAborted();
  let batch;
  try{
   batch=await request('rpc/freight_mail_new_customers_by_day',{method:'POST',signal,body:JSON.stringify({p_day:day,p_after:after})});
  }catch(error){
   if(['PGRST202','42883'].includes(error.code))throw Error('按日期带入接口尚未发布，未读取全量客户。');
   throw error;
  }
  if(!batch||!Number.isInteger(batch.scanned)||batch.scanned<0||batch.scanned>200
   ||!Array.isArray(batch.companies)||!Array.isArray(batch.contacts)
   ||batch.companies.length>batch.scanned
   ||(batch.next_after!==null&&(batch.scanned!==200||typeof batch.next_after!=='string'||!batch.next_after||batch.next_after===after||seen.has(batch.next_after))))throw Error('新增客户读取不完整，请重试。');
  scanned+=batch.scanned;companies.push(...batch.companies);contacts.push(...batch.contacts);
  if(batch.next_after===null)return {scanned,companies,contacts};
  after=batch.next_after;seen.add(after);
 }
}

// Limit the name search at the server; only load mailbox data after choosing a company.
export async function searchMailCompanies(value,request,{signal}={}){
 const name=String(value||'').trim().slice(0,100);
 if([...name].length<2)return [];
 // LIKE metacharacters are not accepted as search terms. Quote the PostgREST
 // value so names containing dots, commas, parentheses or quotes remain literal.
 if(/[%_*\\\u0000-\u001f]/u.test(name))throw Error('请输入客户名称，不使用通配符。');
 const pattern='"%'+name.replaceAll('"','\\"')+'%"';
 const rows=await request('freight_companies?select=id,company_name,region&company_name=ilike.'+
  encodeURIComponent(pattern)+'&order=company_name.asc,id.asc&limit=16',{signal});
 if(!Array.isArray(rows))throw Error('客户搜索结果异常，请重试。');
 const term=name.toLowerCase();
 const rank=row=>{const label=row.company_name.toLowerCase();return label===term?0:label.startsWith(term)?1:2;};
 return rows.sort((a,b)=>rank(a)-rank(b));
}
