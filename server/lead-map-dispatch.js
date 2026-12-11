const DB='https://hcorkkudgicarsmexnqf.supabase.co/rest/v1/';
const KEY='sb_publishable_nB2eShVqNNkND-zOSHYSnQ_Pf2xtBgp';
const JOB=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const respond=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
export function createMapDispatcher({fetcher=fetch,getToken=()=>process.env.MAP_GITHUB_DISPATCH_TOKEN,report=(reason,status)=>console.warn('map-job-dispatch fallback',reason,status??'')}={}){
 return async request=>{
  try{
   const authHeader=request.headers.get('authorization')||'';
   const jwt=authHeader.toLowerCase().startsWith('bearer ')?authHeader.slice(7).trim():'';
   if(!jwt)return respond({error:'请先登录'},401);
   const body=await request.json().catch(()=>({}));
   const id=String(body.job_id||'');
   if(!JOB.test(id))return respond({error:'采集任务 ID 无效'},400);
   const owner=await fetcher(DB+'lead_map_search_jobs?select=id,status&status=eq.queued&id=eq.'+id+'&limit=1',{
    headers:{apikey:KEY,Authorization:'Bearer '+jwt},signal:AbortSignal.timeout(12000)
   });
   if(!owner.ok)return respond({error:'无法验证采集任务权限'},403);
   const rows=await owner.json();
   if(rows.length!==1)return respond({error:'仅能即时启动本人待执行的采集任务'},403);
   const queued=(reason,notice,status)=>{
    report(reason,status);
    return respond({triggered:false,scheduled:true,reason,notice:notice+'；任务仍在排队，定时补跑时间不固定。'});
   };
   const token=getToken()?.trim();
   if(!token)return queued('not_configured','即时启动未配置');

   const dispatch=await fetcher('https://api.github.com/repos/Bion3/supplier-management/actions/workflows/map-lead-search-queue.yml/dispatches',{
    method:'POST',headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28','Content-Type':'application/json'},
    body:JSON.stringify({ref:'main'}),signal:AbortSignal.timeout(12000)
   });
   if(dispatch.status!==204&&dispatch.status!==200){
    const reason=[401,403,404].includes(dispatch.status)?'authorization_or_workflow_access':dispatch.status===429?'rate_limit':'github_rejected';
    return queued(reason,reason==='authorization_or_workflow_access'?'即时启动授权或工作流不可用':reason==='rate_limit'?'即时启动暂时受限':'即时启动未成功',dispatch.status);
   }
   return respond({triggered:true,scheduled:true,notice:'即时启动请求已受理，等待后台领取。每批入库后下方会自动更新。'});
  }catch{report('network_or_timeout');return respond({triggered:false,scheduled:true,reason:'network_or_timeout',notice:'即时启动暂不可用；任务仍在排队，定时补跑时间不固定。'});}
 };
}
