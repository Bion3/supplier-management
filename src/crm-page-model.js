export const crmFilterFields={query:'search',business_region:'business-region-filter',stage:'stage-filter',source:'source-filter',directory:'directory-filter',group:'group-filter',mail_state:'mail-permission-filter',mail_group:'mail-group-filter',mail_sent:'mail-sent-filter',status:'status',due:'due',role:'role-filter',industry:'industry-filter',owner:'owner-filter',contact:'contact-filter',enrichment:'enrichment-filter'};
export function crmViewFilters(view, filters = {}) {
 if (view === 'key') return {focus:'key'};
 if (view === 'peers') return {...filters,role:'同行'};
 return filters;
}
export function mergeRows(previous,next){const rows=new Map(previous.map(r=>[r.id,r]));for(const row of next)rows.set(row.id,{...rows.get(row.id),...row});return [...rows.values()];}
export function pageRequest(filters,page,size,extra={}){return {p_filters:filters,p_offset:(Math.max(1,page)-1)*size,p_limit:size,...extra};}
export function pageCount(total,size){return Math.max(1,Math.ceil(total/size));}

// Some database paths test whether a key exists, not just whether it has text.
export function compactCrmFilters(filters={}){return Object.fromEntries(Object.entries(filters).filter(([,value])=>value!==''&&value!=null));}

// Follow-up and contact activity dates are independent of company creation.
export function crmRecentScope(view,mode,filters={}){
 return view==='all'&&mode==='recent'&&!filters.query&&!filters.business_region&&!filters.mail_state&&!filters.mail_sent&&!filters.due&&!filters.contact_added_from&&!filters.contact_added_to;
}
