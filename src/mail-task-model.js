export async function readTaskHeaders(path,columns,request,{signal,onFirst=()=>{}}={}){
 const rows=[],seen=new Set();
 let offset=0;
 for(let size=100;;size=1000){
  signal?.throwIfAborted();
  const batch=await request(path+(path.includes('?')?'&':'?')+'select='+columns+'&order=created_at.desc,id.desc&limit='+size+'&offset='+offset,{signal});
  signal?.throwIfAborted();
  if(!Array.isArray(batch))throw Error('发送记录返回异常');
  for(const row of batch)if(!seen.has(row.id)){rows.push(row);seen.add(row.id);}
  if(!offset)onFirst(rows.slice());
  if(batch.length<size)return rows;
  offset+=batch.length;
 }
}
export function taskState(row){
 if(row.status==='unknown')return 'unknown';
 if(row.delivery_status?.startsWith('bounce_'))return 'bounce';
 if(['scheduled','sending'].includes(row.status))return 'queue';
 return row.status;
}
export function taskMatch(row,state){
 const value=taskState(row);
 return !state||state===value||state==='issues'&&['failed','unknown','bounce'].includes(value);
}
const anchor='2026-12-11T06:59:40.004Z', start=Date.parse(anchor), end=Date.parse('2026-12-11T07:09:56Z');
export function mailTaskBatches(rows){
 const groups=new Map();
 const first=rows.find(row=>Date.parse(row.created_at)===start&&row.purpose==='开发客户'&&row.owner_id);
 const legacy=first?rows.filter(row=>row.owner_id===first.owner_id&&row.purpose==='开发客户'&&Date.parse(row.created_at)>=start&&Date.parse(row.created_at)<=end&&!row.draft_batch_id):[];
 const legacyIds=legacy.length===868&&new Set(legacy.map(row=>row.recipient.trim().toLowerCase())).size===868?new Set(legacy.map(row=>row.id)):new Set();
 for(const row of rows){
  const key=row.draft_batch_id||(legacyIds.has(row.id)?'legacy-20261211-868':null);
  if(!key)continue;
  if(!groups.has(key))groups.set(key,{key,first:row.created_at,rows:[],counts:{draft:0,queue:0,sent:0,failed:0,unknown:0,bounce:0}});
  const group=groups.get(key);group.rows.push(row);if(row.created_at<group.first)group.first=row.created_at;
  const state=taskState(row);if(Object.hasOwn(group.counts,state))group.counts[state]++;
 }
 return [...groups.values()].sort((a,b)=>b.first.localeCompare(a.first));
}
