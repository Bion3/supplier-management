export function monthDates(month){
 const [year,num]=month.split('-').map(Number);
 const iso=date=>date.toISOString().slice(0,10);
 return {first:month+'-01',last:iso(new Date(Date.UTC(year,num,0))),previous:iso(new Date(Date.UTC(year,num-2,1)))};
}

export function monthlyItems(rows,month,tasks=[]){
 const {first,last,previous}=monthDates(month);
 const groups=new Map(),taskMap=new Map(tasks.map(t=>[t.item_key,t]));
 for(const row of rows){
  if(!groups.has(row.key))groups.set(row.key,{...row,versions:[],active:[],draft:[],prior:[],undated:[]});
  const item=groups.get(row.key);item.versions.push(row);
  if(!row.u){item.undated.push(row);continue;}
  if(row.u>=previous&&(!row.f||row.f<first))item.prior.push(row);
  if(row.u>=first&&(!row.f||row.f<=last))item[row.status==='confirmed'?'active':'draft'].push(row);
 }
 for(const item of groups.values()){
  item.task=taskMap.get(item.key)||{};
  const spans=item.active.map(r=>[r.f||first,r.u,r]).sort((a,b)=>a[0].localeCompare(b[0]));
  let through='';
  for(const [from,to,r] of spans){
   if(r.unreleased==='true'||r.trainFrom||r.trainUntil||r.departures?.length)continue;
   const next=through?new Date(Date.parse(through)+86400000).toISOString().slice(0,10):first;
   if(from<=next&&to>through)through=to;
  }
  item.coverage=through>=last?'整月有价':item.active.length?'部分日期或有条件':'无已启用价';
  item.missing=!item.active.length&&!item.draft.length;
  item.renewable=item.missing&&item.prior.some(r=>r.status==='confirmed'&&r.u<first);
 }
 return [...groups.values()];
}

export function changeLabel(current,previous){
 if(!previous)return '新增或尚无可比旧价';
 let label='价格有变动';
 if(current.amount===previous.amount)label='价格持平';
 else if(current.amount!==''&&previous.amount!==''&&Number.isFinite(Number(current.amount))&&Number.isFinite(Number(previous.amount))){
  label=Number(current.amount)>Number(previous.amount)?'涨价':'降价';
 }
 return label+(current.terms!==previous.terms?' · 费用或条款有变动':'');
}

export function activationIssue(item,row){
 if(!item||!row)return '当前月份无此待启用版本';
 if(item.task.paused)return '本月停做';
 if(item.active.length)return '已有启用价';
 if(item.draft.length>1)return '多版本待核对';
 if(!item.draft.includes(row)||!row.f||!row.u||row.f>row.u||row.trainUntil)return '需核对有效期或班次';
 return '';
}

// A validity view only: never reinterpret the record creation date as validity.
export function currentMonthlyRates(item,today){
 if(item.task?.paused||!/^\d{4}-\d{2}-\d{2}$/.test(today))return [];
 return item.active.filter(r=>/^\d{4}-\d{2}-\d{2}$/.test(r.f||'')&&/^\d{4}-\d{2}-\d{2}$/.test(r.u||'')&&r.f<=today&&today<=r.u);
}
