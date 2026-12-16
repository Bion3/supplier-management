import {checkEmails} from './email-check.js';
import {mailExclusionReason} from '../src/crm-model.js';

const emailKey=value=>value.trim().toLowerCase();
const query=(table,params)=>'/rest/v1/'+table+'?'+new URLSearchParams(params);
const inList=ids=>'in.('+ids.map(id=>JSON.stringify(id)).join(',')+')';

// Only existing visible CRM contact IDs are accepted. DNS determines the new status server-side.
export async function verifyPendingContacts(entries,request,{check=checkEmails,now=()=>new Date().toISOString()}={}){
 if(!Array.isArray(entries)||!entries.length||entries.length>25||entries.some(e=>
  !e||typeof e.id!=='string'||!e.id.length||e.id.length>200||/[\x00-\x1f\x7f]/u.test(e.id)||
  typeof e.value!=='string'||e.value.length>512))throw Error('每次可核实 1 至 25 条邮箱记录。');
 const selected=[...new Map(entries.map(e=>[e.id,e])).values()],ids=selected.map(e=>e.id);
 const rows=await request(query('freight_contacts',{id:inList(ids),channel:'eq.邮箱',select:'id,value,channel,status,email_allowed,company_id,updated_at'}));
 const matching=new Map(rows.map(row=>[row.id,row]));
 const candidates=selected.map(e=>matching.get(e.id)).filter((r,i)=>r?.status==='待核实'&&r.value===selected[i].value);
 const addresses=[...new Set(candidates.map(r=>emailKey(r.value)))];
 const checked=addresses.length?await check(addresses.filter(e=>e.length<=254)):[];
 const results=new Map(checked.map(r=>[r.email,r]));
 const pass=candidates.filter(r=>r.email_allowed===true&&results.get(emailKey(r.value))?.status==='domain_ok');
 const companyIds=[...new Set(pass.map(r=>r.company_id))];
 const companies=new Map(companyIds.length?(await request(query('freight_companies',{id:inList(companyIds),select:'id,development_stage,source_refs'}))).map(c=>[c.id,c]):[]);
 const blocked=new Map(),out=[];
 const response=(entry,state,reason,row)=>({contact_id:entry.id,email:entry.value,state,reason,...(row?{row}:{})});
 async function process(entry){
  const row=matching.get(entry.id);
  if(!row||row.value!==entry.value)return response(entry,'changed','资料已变化，刷新后再试');
  if(row.status!=='待核实')return response(entry,'skipped','已处理，不重复核实');
  const key=emailKey(row.value),checkResult=key.length>254?{status:'invalid',reason:'邮箱格式错误'}:results.get(key);
  if(!checkResult||checkResult.status==='unknown')return response(entry,'retry',checkResult?.reason||'暂无法核实');
  if(checkResult.status==='domain_ok'){
   const company=companies.get(row.company_id);
   if(row.email_allowed!==true)return response(entry,'restricted','域名通过，原有联系限制保留');
   if(!company||mailExclusionReason(company))return response(entry,'restricted','域名通过，客户不在允许联系范围');
   // The legacy daily campaign can enqueue messages on its own. Do not expand its directory cohort.
   if(company.id.startsWith('dir-'))return response(entry,'restricted','域名通过，名录客户暂不自动开放发送');
   if(!blocked.has(key))blocked.set(key,request('/rest/v1/rpc/freight_mail_email_blocked',{method:'POST',body:JSON.stringify({p_email:key})}));
   if(await blocked.get(key)!==false)return response(entry,'restricted','域名通过，同一地址有停发限制');
  }
  const status=checkResult.status==='domain_ok'?'有效':'失效';
  const changed=await request(query('freight_contacts',{
   id:'eq.'+row.id,channel:'eq.邮箱',status:'eq.待核实',value:'eq.'+row.value,
   company_id:'eq.'+row.company_id,updated_at:'eq.'+row.updated_at,
   ...(status==='有效'?{email_allowed:'eq.true'}:{})
  }),{method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify({status,updated_at:now()})});
  if(changed.length!==1)return response(entry,'changed','资料已变化，刷新后再试');
  return response(entry,status==='有效'?'passed':'invalid',status==='有效'?'域名通过，已进入可选收件人':checkResult.reason,changed[0]);
 }
 for(let i=0;i<selected.length;i+=5)out.push(...await Promise.all(selected.slice(i,i+5).map(async entry=>{
  try{return await process(entry);}catch{return response(entry,'retry','核实结果暂未保存，请刷新后重试');}
 })));
 return out;
}
