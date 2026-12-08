const unresolved='status.in.(draft,scheduled,sending,failed,unknown),delivery_status.in.(bounce_invalid,bounce_policy,bounce_dns,bounce_temporary,bounce_review)';
export function mailHistoryPath(scope,now=Date.now()){
 const table='freight_mail_messages';
 if(scope==='all')return table;
 if(scope!=='30'&&scope!=='90')throw Error('无效的邮件历史范围');
 const shifted=new Date(+now+8*3600000),today=shifted.toISOString().slice(0,10);
 const from=new Date(Date.parse(today+'T00:00:00+08:00')-(Number(scope)-1)*86400000).toISOString();
 // Tasks, failures, and bounces remain visible regardless of date.
 const test='(sent_at.gte.'+from+',and(sent_at.is.null,created_at.gte.'+from+'),'+unresolved+')';
 return table+'?or='+encodeURIComponent(test);
}
