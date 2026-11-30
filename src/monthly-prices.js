import {cloudRequest,syncAuthShell} from './cloud.js';
import {monthlyItems,monthDates,changeLabel} from './monthly-price-model.js';
import {enableCost} from './cost-enable-model.js';
import {truckingVersion as enableDelivery} from './overseas-delivery-model.js';

const modules={
 fcl:['整柜铁路','freight_fcl_rail_rates','fcl-rail'],rail:['拼箱铁路','freight_rail_plans','rail-rates'],
 trucking:['整柜拖车','freight_trucking_rates','trucking'],rental:['集装箱租赁','freight_container_rental_rates','container-rental'],
 linehaul:['国内拼箱干线','freight_domestic_rates','rates'],pickup:['本地提货','freight_domestic_rates','pickup-rates'],
 delivery:['境外配送','freight_overseas_delivery_rates','overseas-delivery']
};
const $=id=>document.getElementById(id);
const el=(tag,text)=>{const node=document.createElement(tag);node.textContent=text;return node;};
function button(text,handler){const node=el('button',text);node.type='button';node.onclick=handler;return node;}
const now=new Date(),china=new Date(now.getTime()+8*3600000);
$('month').value=new Date(Date.UTC(china.getUTCFullYear(),china.getUTCMonth()+1,1)).toISOString().slice(0,7);
$('kind').append(new Option('全部板块',''),...Object.entries(modules).map(([k,[label]])=>new Option(label,k)));
let items=[],selected=null,generation=0,busy=false;
async function load(){
 const month=$('month').value,seq=++generation;
 items=[];$('groups').replaceChildren();if(!month)return;
 $('notice').textContent='正在读取采购价…';
 try{
  const first=monthDates(month).first;
  const tasks=async()=>{const result=[];for(let offset=0;;offset+=500){
   const page=await cloudRequest('freight_monthly_price_followups?month_start=eq.'+first+'&order=item_key&limit=500&offset='+offset);
   result.push(...page);if(page.length<500)return result;
  }};
  const [rows,notes]=await Promise.all([cloudRequest('rpc/freight_monthly_price_rows',{method:'POST',body:JSON.stringify({p_month:first})}),tasks()]);
  if(seq!==generation)return;items=monthlyItems(rows,month,notes);render();
 }catch(error){if(seq===generation)$('notice').textContent='读取失败：'+error.message;}
}
function render(){
 const mode=$('view').value,kind=$('kind').value,query=$('search').value.trim().toLowerCase();
 const filtered=items.filter(i=>(!kind||kind===i.kind)&&[i.supplier,i.origin,i.destination,...Object.values(i.specs)].join(' ').toLowerCase().includes(query)
 &&(mode==='paused'?i.task.paused:!mode||!i.task.paused&&({draft:i.draft.length,renew:i.renewable,missing:i.missing,partial:i.coverage==='部分日期或有条件'})[mode]));
 const groups=new Map();
 for(const i of filtered){const key=modules[i.kind][0]+' · '+i.supplier;if(!groups.has(key))groups.set(key,[]);groups.get(key).push(i);}
 $('groups').replaceChildren();$('notice').textContent='共 '+filtered.length+' 个价格项 · '+groups.size+' 个供应商板块';
 for(const [name,rows] of [...groups].sort(([a],[b])=>a.localeCompare(b,'zh'))){
  const details=document.createElement('details');details.append(el('summary',name+'　'+rows.length+' 项　｜　有启用价 '+rows.filter(i=>i.active.length).length+'　待确认 '+rows.filter(i=>i.draft.length).length+'　缺价 '+rows.filter(i=>i.missing).length));
  details.ontoggle=()=>{if(!details.open||details.children.length>1)return;
   const choices=new Map();
   const action=mode==='renew'?'批量续用':mode==='draft'?'批量启用':'';
   const run=button(action,()=>batchWrite([...choices.values()],mode==='renew'));
   const pickAll=document.createElement('input');pickAll.type='checkbox';pickAll.setAttribute('aria-label','选择本组全部可处理项');
   const boxes=[];if(action){const bar=el('div','');bar.className='filters';bar.append(pickAll,run);details.append(bar);run.disabled=true;
    pickAll.onchange=()=>{const checked=pickAll.checked;for(const box of boxes){box.checked=checked;box.onchange();}};
   }
   const wrap=el('div','');wrap.className='scroll';const table=document.createElement('table');wrap.append(table);details.append(wrap);
   const head=table.createTHead().insertRow();for(const h of ['线路 / 口径','当前核价','维护进度','负责人 / 跟进日','操作'])head.append(el('th',h));
   const body=table.createTBody();
   for(const i of rows){
    const tr=body.insertRow();tr.insertCell().textContent=i.origin+' → '+i.destination+'　'+Object.values(i.specs).flat().filter(Boolean).join(' · ');
    tr.insertCell().textContent=i.coverage+(i.active.some(r=>r.renewed)?' · 已沿用':'');
    tr.insertCell().textContent=i.task.paused?'本月停做':[i.draft.length?'待确认 '+i.draft.length+' 条':'',i.undated.length?'有效期未填':'',i.missing?'缺价待追':''].filter(Boolean).join(' · ')||'已维护';
    tr.insertCell().textContent=[i.task.owner_name,i.task.follow_date].filter(Boolean).join(' · ')||'—';
    const cell=tr.insertCell();cell.append(button('维护',()=>openItem(i)));
    const candidates=mode==='renew'?i.prior.filter(r=>r.status==='confirmed'&&r.u<monthDates($('month').value).first&&!r.trainUntil&&!r.departures?.length):
     i.draft.filter(r=>r.f&&r.u&&!r.trainUntil);
    if(action&&candidates.length===1&&!i.active.length&&!i.task.paused){
     const box=document.createElement('input');box.type='checkbox';box.setAttribute('aria-label','选择 '+i.origin+' → '+i.destination);boxes.push(box);cell.prepend(box);
     box.onchange=()=>{if(box.checked)choices.set(i.key,[i,candidates[0]]);else choices.delete(i.key);run.disabled=!choices.size;};
    }
   }
  };$('groups').append(details);
 }
}
function openItem(i){
 selected=i;$('title').textContent=i.supplier+' · '+i.origin+' → '+i.destination;$('owner').value=i.task.owner_name||'';$('due').value=i.task.follow_date||'';$('paused').checked=!!i.task.paused;
 $('action-notice').textContent='';$('module').href='/'+modules[i.kind][2]+'.html';$('versions').replaceChildren();
 for(const r of i.versions.slice().reverse()){
  const article=document.createElement('article'),price=r.amount!==''?r.amount:'见费用明细';
  const category=i.active.includes(r)?'当前核价':i.draft.includes(r)?'待确认新价':i.undated.includes(r)?'有效期待补':'上月价格';
  article.append(el('strong',category+' · '+(r.specs['币种']||(i.kind==='rail'?'USD':''))+' '+price),
   el('p',[(r.f||'起日未填')+' 至 '+(r.u||'截止日未填'),r.trainUntil?'适用班列 '+r.trainFrom+' 至 '+r.trainUntil:'',r.unreleased==='true'?'仅限未放箱':'',r.note].filter(Boolean).join('\n')));
  const prev=i.versions.find(x=>x.id===r.oldId)||i.prior.filter(x=>x.id!==r.id&&x.u<monthDates($('month').value).first).at(-1);
  if(i.draft.includes(r))article.append(el('p',changeLabel(r,prev)+(prev?'　'+prev.amount+' → '+price:'')));
  if(!i.task.paused&&i.draft.includes(r)&&!i.active.length&&r.f&&r.u&&!r.trainUntil)article.append(button('审核并启用',()=>writeVersion(i,r,false)));
  if(!i.task.paused&&i.renewable&&r.status==='confirmed'&&i.prior.includes(r))article.append(button('沿用此价至所选月末',()=>writeVersion(i,r,true)));
  $('versions').append(article);
 }
 $('detail').showModal();
}
async function perform(work){
 if(busy)return;busy=true;
 try{await work();$('detail').close();await load();}catch(error){$('action-notice').textContent=error.message;}finally{busy=false;}
}
async function writeVersion(i,r,renew){
 const {first,last}=monthDates($('month').value),table=modules[i.kind][1];
 if(!confirm((renew?'沿用此价并延长至 '+last:'确认启用此采购价')+'？\n'+i.supplier+' · '+i.origin+' → '+i.destination+' · '+r.amount))return;
 await perform(()=>commitVersions([[i,r]],renew));
}
async function batchWrite(choices,renew){
 if(!choices.length||busy)return;
 const {first,last}=monthDates($('month').value),supplier=choices[0][0].supplier;
 if(!confirm(supplier+' · '+choices.length+' 条'+(renew?'沿用至 '+last:'确认启用')+'？\n'+choices.slice(0,6).map(([i,r])=>i.origin+' → '+i.destination+' '+r.amount+'（原截止 '+r.u+'）').join('\n')+(choices.length>6?'\n…':'')+'\n维护月份 '+first.slice(0,7)))return;
 busy=true;
 try{await commitVersions(choices,renew);await load();}
 catch(error){$('notice').textContent='批量操作未确认，请刷新核对：'+error.message;}
 finally{busy=false;}
}
async function commitVersions(choices,renew){
 const {first,last}=monthDates($('month').value),type=choices[0][0].kind,table=modules[type][1];
 const originals=new Map();
 for(let start=0;start<choices.length;start+=50){
  const ids=choices.slice(start,start+50).map(([,r])=>r.id);
  const rows=await cloudRequest(table+'?id=in.('+ids.join(',')+')');
  for(const row of rows)originals.set(row.id,row);
 }
 const payloads=choices.map(([i,r])=>{
  const row=originals.get(r.id);if(!row||row.status!==r.status)throw Error('原价已更新，请刷新。');
  const q=row.inputs||row.quote;
  if(renew&&(r.trainUntil||r.departures?.length||q.etd))throw Error('指定班次须在原成本板块核实日期后续用。');
  const kind=['linehaul','pickup'].includes(i.kind)?'domestic':i.kind;
  if(renew){
   const marker={previousId:row.id,from:first,until:last};
   if(row.inputs){row.valid_from=first;row.valid_until=last;q.renewal=marker;const a=q.external?.[q.selected];if(a)a.validUntil=last;}
   else {q.validFrom=first;q.validUntil=last;q.renewal=marker;}
  }
  return kind==='delivery'?enableDelivery(row,{status:'confirmed'}):enableCost({...row,status:'draft'},kind);
 });
 await cloudRequest('rpc/freight_monthly_price_commit',{method:'POST',body:JSON.stringify({p_table:table,p_rows:payloads})});
}
$('save-task').onclick=()=>perform(async()=>{
 await cloudRequest('freight_monthly_price_followups?on_conflict=month_start,item_key',{method:'POST',headers:{Prefer:'resolution=merge-duplicates'},body:JSON.stringify({month_start:monthDates($('month').value).first,item_key:selected.key,owner_name:$('owner').value.trim(),follow_date:$('due').value||null,paused:$('paused').checked})});
});
for(const id of ['kind','view','search'])$(id).addEventListener(id==='search'?'input':'change',render);
$('refresh').onclick=load;$('month').onchange=load;syncAuthShell();load();
