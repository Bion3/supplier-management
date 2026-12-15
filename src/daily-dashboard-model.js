export const DAY=86400000;
export function chinaDay(date){
 const epoch=(date instanceof Date?date:new Date(date)).getTime();
 if(!Number.isFinite(epoch))return '';
 return new Date(epoch+8*3600000).toISOString().slice(0,10);
}
export function chinaMidnight(now=new Date()){
 const day=chinaDay(now);
 return new Date(day+'T00:00:00+08:00');
}
export function rangeStart(range,now=new Date()){
 const offset=range==='today'?0:range==='7d'?6:29;
 return new Date(chinaMidnight(now).getTime()-offset*DAY);
}
export function normalizeRun(kind,item){
 const status=String(item.status||'').toLowerCase();
 const bounce=kind==='mail'&&String(item.delivery_status||'').startsWith('bounce_');
 const phase=bounce?'attention':
  ['running','processing','in_progress','sending'].includes(status)?'running':
  ['queued','pending','scheduled'].includes(status)?'queued':
  status==='draft'?'draft':
  ['failed','error','partial','unknown'].includes(status)?'attention':
  ['completed','success','sent'].includes(status)?'completed':'unknown';
 const date=kind==='exhibition'?item.started_at:kind==='mail'?item.created_at||item.scheduled_at:item.created_at;
 const started=kind==='exhibition'?item.started_at:kind==='mail'?item.send_started_at||item.created_at:item.started_at||item.created_at;
 const finish=kind==='exhibition'?item.finished_at:kind==='mail'?item.sent_at:item.completed_at||item.finished_at||item.updated_at;
 const numbers=kind==='map'?{count:item.processed||0,result:item.inserted||0,metric:'新增企业'}:
  kind==='enrich'?{count:item.checked_pages||0,result:item.added_count||0,metric:'新增联系方式'}:
  kind==='exhibition'?{count:item.scanned||0,result:item.added||0,metric:'新增展商'}:
  {count:1,result:status==='sent'?1:0,metric:'服务器已接受'};
 const target=kind==='map'?[item.city,item.keyword,item.radius_km+'km'].filter(Boolean).join(' · '):
  kind==='enrich'?'官网联系方式核实 · '+String(item.lead_id||'').slice(0,8):
  kind==='exhibition'?'每日展会 / 展商同步':'邮件任务 · '+String(item.id||'').slice(0,8);
 return {id:item.id,kind,status,phase,date,started,finish,target,...numbers,
  detail:kind==='map'?item.error_message:kind==='enrich'?item.error:kind==='exhibition'?item.summary:kind==='mail'?(bounce?'退信 · '+item.delivery_status:item.error||''):'',
  errors:kind==='exhibition'?item.errors:null,
  pending:kind==='exhibition'?item.pending||0:0,
  failed:kind==='exhibition'?item.failed||0:0,
  attempts:kind==='enrich'?item.attempts||0:0,
  source:item};
}
export function dailyStats(rows){
 return {total:rows.length,running:rows.filter(x=>x.phase==='running').length,
  completed:rows.filter(x=>x.phase==='completed').length,
  attention:rows.filter(x=>x.phase==='attention').length,
  leads:rows.filter(x=>x.kind==='map').reduce((sum,x)=>sum+x.result,0),
  contacts:rows.filter(x=>x.kind==='enrich').reduce((sum,x)=>sum+x.result,0)};
}
export function isStale(row,now=new Date()){
 if(row.phase!=='running')return false;
 const t=new Date(row.started||row.date).getTime();
 return Number.isFinite(t)&&now.getTime()-t>3*3600000;
}

export function isOverdueMail(row,now=new Date()){
 if(row.kind!=='mail'||row.phase!=='queued'||!row.source?.scheduled_at)return false;
 const due=new Date(row.source.scheduled_at).getTime();
 return Number.isFinite(due)&&now.getTime()-due>2*3600000;
}


// Use the public quote catalogue as the source of truth; a failed read is not missing coverage.
export function websiteQuoteWarnings(result){
 if(result?.status!=='fulfilled'||!Array.isArray(result.value)
    ||result.value.some(row=>typeof row?.transport!=='string'||!row.transport.trim())){
  return [{type:'unavailable',label:'官网报价暂无法核验',detail:'读取失败，请重试。'}];
 }
 const covered=new Set(result.value.map(row=>row.transport));
 return [
  {mode:'fcl',name:'整柜',path:'/fcl-rail.html'},
  {mode:'lcl',name:'拼箱',path:'/rail-rates.html'}
 ].filter(item=>!covered.has(item.mode)).map(({mode,name,path})=>({
  type:'missing',mode,label:'官网'+name+'暂无有效报价',detail:'请核对有效期及卖价采用状态。',
  href:path+'#website-sale-adoption'
 }));
}
