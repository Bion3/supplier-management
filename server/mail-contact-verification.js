import {checkEmails} from './email-check.js';

const emailKey=value=>value.trim().toLowerCase();
const query=(table,params)=>'/rest/v1/'+table+'?'+new URLSearchParams(params);
const inList=ids=>'in.('+ids.map(id=>JSON.stringify(id)).join(',')+')';

// DNS is data hygiene only. It never changes the contact validity or sending permission.
export async function verifyPendingContacts(entries,request,{check=checkEmails,now=()=>new Date().toISOString()}={}){
 if(!Array.isArray(entries)||!entries.length||entries.length>25||entries.some(e=>
  !e||typeof e.id!=='string'||!e.id.length||e.id.length>200||/[\x00-\x1f\x7f]/u.test(e.id)||
  typeof e.value!=='string'||e.value.length>512))throw Error('每次可核实 1 至 25 条邮箱记录。');
 const selected=[...new Map(entries.map(e=>[e.id,e])).values()],ids=selected.map(e=>e.id);
 const rows=await request(query('freight_contacts',{id:inList(ids),channel:'eq.邮箱',select:'id,value,channel,status,email_allowed,company_id,updated_at,mail_dns_result'}));
 const matching=new Map(rows.map(row=>[row.id,row]));
 const ready=(row,entry)=>row?.value===entry.value&&row.status!=='失效'&&row.mail_dns_result==null;
 const addresses=[...new Set(selected.flatMap(e=>{const row=matching.get(e.id);return ready(row,e)?[emailKey(row.value)]:[];}))];
 const checked=addresses.length?await check(addresses.filter(e=>e.length<=254)):[];
 const results=new Map(checked.map(r=>[r.email,r])),out=[];
 const response=(entry,state,reason,row)=>({contact_id:entry.id,email:entry.value,state,reason,...(row?{row}:{})});
 async function process(entry){
  const row=matching.get(entry.id);
  if(!row||row.value!==entry.value)return response(entry,'changed','资料已变化，刷新后再试');
  if(!ready(row,entry))return response(entry,'skipped','已检查或已失效，不重复核实');
  const key=emailKey(row.value),result=key.length>254?{status:'invalid',reason:'邮箱格式错误'}:results.get(key);
  if(!result||!['domain_ok','invalid'].includes(result.status))return response(entry,'retry',result?.reason||'暂无法核实');
  const changed=await request(query('freight_contacts',{
   id:'eq.'+row.id,channel:'eq.邮箱',value:'eq.'+row.value,company_id:'eq.'+row.company_id,
   updated_at:'eq.'+row.updated_at,mail_dns_result:'is.null'
  }),{method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify({mail_dns_result:result.status,mail_dns_checked_at:now()})});
  if(changed.length!==1)return response(entry,'changed','资料已变化，刷新后再试');
  return response(entry,result.status==='domain_ok'?'passed':'invalid',result.reason,changed[0]);
 }
 for(let i=0;i<selected.length;i+=5)out.push(...await Promise.all(selected.slice(i,i+5).map(async entry=>{
  try{return await process(entry);}catch{return response(entry,'retry','核实结果暂未保存，请刷新后重试');}
 })));
 return out;
}
