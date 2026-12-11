export const MAP_LEAD_FIELDS='id,provider_place_id,company_name,website,address,map_lat,map_lng,map_category,review_status,contacts,verification_status,enrichment_result_category,enrichment_result_note,enrichment_checked_at';
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export function mapJobLeadQuery(job,fields=MAP_LEAD_FIELDS){
 if(!uuid.test(job?.id)||!uuid.test(job?.task_id))throw Error('采集任务编号无效');
 return 'lead_discovery_leads?select='+fields+'&task_id=eq.'+job.task_id+
  '&source_evidence=cs.'+encodeURIComponent(JSON.stringify([{job_id:job.id}]))+'&review_status=neq.rejected&order=id.asc&limit=500';
}
export function inMapJobArea(job,query){
 return !!job&&job.city.toLowerCase()===query.city.toLowerCase()&&job.radius_km===query.radius_km&&
  Math.abs(job.center_lat-query.center_lat)<1e-7&&Math.abs(job.center_lng-query.center_lng)<1e-7;
}
export function mapJobMatches(job,query){
 return inMapJobArea(job,query)&&job.keyword.trim().toLowerCase()===query.keyword.trim().toLowerCase()&&job.customer_type===query.customer_type;
}
export const jobResultSnapshot=job=>job.id+':'+job.inserted;
export function jobProgressText(job,now=Date.now()){
 const mins=Math.max(0,Math.floor((now-Date.parse(job.created_at))/60000)||0);
 const state=job.status==='queued'?(mins>=10?'排队已 '+mins+' 分钟 · 后台尚未领取，可重试启动':'等待后台领取 · 已排队 '+mins+' 分钟'):
  job.status==='running'?(job.processed?'正在分批入库':'正在读取地图数据 · 尚未入库'):
  job.status==='completed'?'采集完成':job.status==='failed'?'采集失败':'状态待确认';
 return job.city+' · '+job.keyword+' · '+state+' · 已处理 '+job.processed+' 条 · 新增 '+job.inserted+' 家 · 跳过 '+job.skipped+' 条'+(job.error_message?' · '+job.error_message:'');
}
