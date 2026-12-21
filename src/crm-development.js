import {installContactProgress} from './contact-progress.js';
import {appRequest,currentUser} from './cloud.js';
export function contactGap(company,contacts){const rows=contacts.filter(r=>r.company_id===company.id&&r.status!=='失效'&&String(r.value||'').trim());return {email:!rows.some(r=>r.channel==='邮箱'),phone:!rows.some(r=>r.channel==='电话')};}
export function contactGapIndex(companies,contacts){const result=new Map(companies.map(c=>[c.id,{email:true,phone:true}]));for(const r of contacts){const gap=result.get(r.company_id);if(!gap||r.status==='失效'||!String(r.value||'').trim())continue;if(r.channel==='邮箱')gap.email=false;if(r.channel==='电话')gap.phone=false;}return result;}
export function contactSource(company){const refs=(company.source_refs||[]).filter(r=>r&&typeof r==='object'&&(r.lead_id||r.exhibitor_id)&&/^https:\/\//.test(r.website||''));return refs.find(r=>r._enrichment_state==='uncollected')||refs[0];}
export function installDirectDevelopment(ctx){
 const $=id=>document.getElementById(id),progress=installContactProgress('crm:'+(currentUser()?.id||'guest'));
 let preparing=false;
 const note=text=>{$('crm-completion-notice').textContent=text;};
 const scope=()=>JSON.stringify([currentUser()?.id,ctx.getEpoch?.(),[...ctx.selected].sort()]);
 function guard(stamp){if(stamp!==scope()||!currentUser())throw Error('账号或客户范围已变化，已停止后续补全。');}
 async function complete(company){
  const source=contactSource(company);if(!source)return false;
  const result=await appRequest('/api/lead-enrich',{method:'POST',body:JSON.stringify(source.lead_id?{lead_id:source.lead_id}:{action:'enrich-exhibitor',exhibitor_id:source.exhibitor_id})});
  if(result.error)throw Error(result.error);return result;
 }
 $('complete-selected-contacts').onclick=async()=>{
  if(preparing||progress.active)return;
  const stamp=scope(),button=$('complete-selected-contacts');
  preparing=true;button.disabled=true;
  let started=false;
  try{
   guard(stamp);await ctx.prepareSelection?.();guard(stamp);
   const gaps=contactGapIndex(ctx.getCompanies(),ctx.getContacts());
   const rows=ctx.getCompanies().filter(c=>ctx.selected.has(c.id)&&contactSource(c)&&(gaps.get(c.id).email||gaps.get(c.id).phone)&&(!c._enrichment_state?!ctx.isLowerPriority?.(c):c._enrichment_state==='uncollected')).sort((a,b)=>{
    const x=gaps.get(a.id),y=gaps.get(b.id);return Number(y.email)+Number(y.phone)-Number(x.email)-Number(x.phone);
   });
   if(!rows.length){note('所选客户没有可首次补全的项目。可按「未采集 · 可首次补全」筛选。');return;}
   progress.start(Math.min(100,rows.length),'客户联系方式补全');started=true;
   let done=0,failed=0,skipped=0;
   for(const row of rows){
    if(done+failed>=100)break;
    guard(stamp);progress.begin(row.company_name);
    try{
     const r=await complete(row);guard(stamp);
     progress.finish({name:row.company_name,added:r.added,skipped:r.skipped,pages:r.checked_pages,reason:r.reason});
     if(r.skipped)skipped++;else done++;
    }catch(e){guard(stamp);progress.finish({name:row.company_name,error:e.message});failed++;}
    note('联系方式补全：已处理 '+(done+failed)+' / '+Math.min(100,rows.length)+' 家；跳过 '+skipped+' 家（不占名额）。');
   }
   await ctx.refresh();
   note('已检查 '+done+' 家企业官网，失败 '+failed+' 家；跳过 '+skipped+' 家（不占名额）；公开联系方式已自动同步，未公布的继续标记待补全。');
  }catch(e){if(started)progress.interrupt(e.message);note(e.message);}
  finally{preparing=false;if(started&&progress.active)progress.complete();button.disabled=false;ctx.render();}
 };
 return {complete:async(company,button)=>{
  if(preparing||progress.active)return;
  if(!contactSource(company)){ctx.open(company.id);return;}
  const stamp=scope();let recorded=false;
  progress.start(1,'客户联系方式补全');progress.begin(company.company_name);button.disabled=true;
  try{
   guard(stamp);const r=await complete(company);guard(stamp);
   progress.finish({name:company.company_name,added:r.added,skipped:r.skipped,pages:r.checked_pages,reason:r.reason});recorded=true;
   await ctx.refresh();note(r.skipped?'已跳过：'+(r.reason||'已有补全记录'):'官网已检查，新增 '+(r.added||0)+' 条公开联系方式。');
  }catch(e){if(stamp!==scope()||recorded)progress.interrupt(e.message);else progress.finish({name:company.company_name,error:e.message});note('补全未完成：'+e.message);}
  finally{if(progress.active)progress.complete();button.disabled=false;ctx.render();}
 }};
}
