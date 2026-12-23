import {send} from '@vercel/queue';
import {queueOptions} from '../src/mail-rules.js';
const url='https://hcorkkudgicarsmexnqf.supabase.co/rest/v1/rpc/freight_week_dispatch';
const key='sb_publishable_nB2eShVqNNkND-zOSHYSnQ_Pf2xtBgp';

export function createDailyHandler({enqueue=send,fetcher=fetch,env=process.env}={}){
  return async function GET(request){
    if(!env.CRON_SECRET||!env.MAIL_WORKER_SECRET||request.headers.get('authorization')!==`Bearer ${env.CRON_SECRET}`)
      return Response.json({error:'Unauthorized'},{status:401});
    try{
      const response=await fetcher(url,{method:'POST',headers:{apikey:key,'Content-Type':'application/json'},
        body:JSON.stringify({p_secret:env.MAIL_WORKER_SECRET}),signal:AbortSignal.timeout(20000)});
      if(!response.ok)throw Error();
      const rows=await response.json();
      if(!Array.isArray(rows)||rows.length>1000||rows.some(row=>!(/^[a-f0-9-]{36}$/i.test(row?.id))||!Number.isFinite(Date.parse(row.scheduled_at))))throw Error();
      for(let i=0;i<rows.length;i+=10){
        await Promise.all(rows.slice(i,i+10).map(({id,scheduled_at})=>
          enqueue('freight-mail',{id},queueOptions(id,scheduled_at))));
      }
      return Response.json({prepared:rows.length,queued:rows.length},{headers:{'Cache-Control':'no-store'}});
    }catch{
      return Response.json({error:'Daily preparation failed'},{status:500});
    }
  };
}
