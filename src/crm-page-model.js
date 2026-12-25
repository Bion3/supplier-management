export const crmFilterFields={query:'search',business_region:'business-region-filter',stage:'stage-filter',source:'source-filter',directory:'directory-filter',group:'group-filter',mail_state:'mail-permission-filter',mail_group:'mail-group-filter',mail_sent:'mail-sent-filter',status:'status',due:'due',role:'role-filter',industry:'industry-filter',owner:'owner-filter',contact:'contact-filter',enrichment:'enrichment-filter'};
export function crmViewFilters(view, filters = {}) {
 if (view === 'key') return {focus:'key'};
 if (view === 'peers') return {...filters,role:'同行'};
 if (view === 'government') return {...filters,role:'政企'};
 return filters;
}
export function mergeRows(previous,next){const rows=new Map(previous.map(r=>[r.id,r]));for(const row of next)rows.set(row.id,{...rows.get(row.id),...row});return [...rows.values()];}
export function pageRequest(filters,page,size,extra={}){return {p_filters:filters,p_offset:(Math.max(1,page)-1)*size,p_limit:size,...extra};}
export function pageCount(total,size){return Math.max(1,Math.ceil(total/size));}

// Some database paths test whether a key exists, not just whether it has text.
export function compactCrmFilters(filters={}){return Object.fromEntries(Object.entries(filters).filter(([,value])=>value!==''&&value!=null));}

// Follow-up and contact activity dates are independent of company creation.
export function crmRecentScope(view,mode,filters={}){
 return view==='all'&&mode==='recent'&&filters.role!=='政企'&&!filters.query&&!filters.business_region&&!filters.mail_state&&!filters.mail_sent&&!filters.due&&!filters.contact_added_from&&!filters.contact_added_to;
}

// Never treat hidden history, unknown outcomes, or draft creation as a sent timestamp.
export function crmLastSentLabel(company){
 if(company?._mail_history_visible===false)return {text:'无权限查看',title:'当前账号无邮件记录查看权限'};
 if(company?._mail_history_visible!==true)return {text:'—',title:'发送记录尚未加载'};
 if(company._mail_has_sent!==true)return {text:'未发送',title:'没有成功发送的非测试邮件记录'};
 if(!company._mail_last_sent_at)return {text:'已发送 · 时间待核实',title:'有成功发送记录，但没有确认的发送时间'};
 const date=new Date(company._mail_last_sent_at);
 if(!Number.isFinite(date.getTime()))return {text:'已发送 · 时间待核实',title:'发送时间无法识别'};
 const time=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(date);
 return {text:time,title:'最近成功发送（北京时间）：'+time};
}
