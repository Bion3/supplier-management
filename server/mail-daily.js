// Cron only prepares a review list. Delivery stays in the existing mail workspace.
const url='https://hcorkkudgicarsmexnqf.supabase.co/rest/v1/rpc/freight_marketing_daily';
const key='sb_publishable_nB2eShVqNNkND-zOSHYSnQ_Pf2xtBgp';

export function createDailyHandler({fetcher=fetch,env=process.env}={}){
  return async function GET(request){
    if(!env.CRON_SECRET||!env.MAIL_WORKER_SECRET||request.headers.get('authorization')!==`Bearer ${env.CRON_SECRET}`)
      return Response.json({error:'Unauthorized'},{status:401});
    try{
      const response=await fetcher(url,{method:'POST',headers:{apikey:key,'Content-Type':'application/json'},
        body:JSON.stringify({p_secret:env.MAIL_WORKER_SECRET}),signal:AbortSignal.timeout(20000)});
      if(!response.ok)throw Error();
      const prepared=await response.json();
      if(!Number.isInteger(prepared)||prepared<0||prepared>1000)throw Error();
      return Response.json({prepared,queued:0},{headers:{'Cache-Control':'no-store'}});
    }catch{
      return Response.json({error:'Daily preparation failed'},{status:500});
    }
  };
}
