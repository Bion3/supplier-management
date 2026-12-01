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
$('month').value=china.toISOString().slice(0,7);
$('view').value='draft';
$('kind').append(new Option('全部板块',''),...Object.entries(modules).map(([k,[label]])=>new Option(label,k)));
let items=[],selected=null,generation=0,busy=false;
async function load(){
 const month=$('month').value,seq=++generation;
 items=[];$('groups').replaceChildren();$('batch').hidden=true;if(!month){$('notice').textContent='请选择维护月份';return;}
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
 const renew=mode==='renew', batchMode=renew||mode==='draft'||!mode;
 const eligible=new Map(),chosen=new Map(),boxes=new Map();
 for(const i of filtered){
  if(!batchMode||i.task.paused||i.active.length)continue;
  const candidates=renew?i.prior.filter(r=>r.status==='confirmed'&&r.u<monthDates($('month').value).first&&!r.trainUntil&&!r.departures?.length):i.draft;
  if(candidates.length!==1)continue;
  const r=candidates[0];
  if(!renew&&(!r.f||!r.u||r.trainUntil))continue;
  eligible.set(i.key,[i,r]);
 }
 const all=$('pick-all'),run=$('apply-batch');
 $('batch').hidden=!batchMode;
 function updateSelection(){
  all.checked=eligible.size>0&&chosen.size===eligible.size;
  all.indeterminate=chosen.size>0&&!all.checked;
  all.disabled=!eligible.size;run.disabled=!chosen.size;
  run.textContent=renew?'批量续用':'批量启用';
  $('selection').textContent='已选 '+chosen.size+' / 可处理 '+eligible.size+' 项';
 }
 all.onchange=()=>{
  chosen.clear();
  if(all.checked)for(const [key,value] of eligible)chosen.set(key,value);
  for(const [key,box] of boxes)box.checked=chosen.has(key);
  updateSelection();
 };
 run.onclick=()=>batchWrite([...chosen.values()],renew);
 updateSelection();
 for(const [name,rows] of [...groups].sort(([a],[b])=>a.localeCompare(b,'zh'))){
  const details=document.createElement('details');details.append(el('summary',name+'　'+rows.length+' 项　｜　有启用价 '+rows.filter(i=>i.active.length).length+'　待确认 '+rows.filter(i=>i.draft.length).length+'　缺价 '+rows.filter(i=>i.missing).length));
  details.ontoggle=()=>{if(!details.open||details.children.length>1)return;
   const wrap=el('div','');wrap.className='scroll';const table=document.createElement('table');wrap.append(table);details.append(wrap);
   const head=table.createTHead().insertRow();for(const h of ['线路 / 口径','当前核价','维护进度','负责人 / 跟进日','操作'])head.append(el('th',h));
   const body=table.createTBody();
   for(const i of rows){
    const tr=body.insertRow();tr.insertCell().textContent=i.origin+' → '+i.destination+'　'+Object.values(i.specs).flat().filter(Boolean).join(' · ');
    tr.insertCell().textContent=i.coverage+(i.active.some(r=>r.renewed)?' · 已沿用':'');
    tr.insertCell().textContent=i.task.paused?'本月停做':[i.draft.length?'待确认 '+i.draft.length+' 条':'',i.undated.length?'有效期未填':'',i.missing?'缺价待追':''].filter(Boolean).join(' · ')||'已维护';
    tr.insertCell().textContent=[i.task.owner_name,i.task.follow_date].filter(Boolean).join(' · ')||'—';
    const cell=tr.insertCell();cell.append(button('维护',()=>openItem(i)));
    if(eligible.has(i.key)){
     const box=document.createElement('input');box.type='checkbox';box.checked=chosen.has(i.key);
     box.setAttribute('aria-label','选择 '+i.origin+' → '+i.destination);boxes.set(i.key,box);cell.prepend(box);
     box.onchange=()=>{if(box.checked)chosen.set(i.key,eligible.get(i.key));else chosen.delete(i.key);updateSelection();};
    }else if(mode==='draft'){
     cell.append(el('small',i.active.length?' 已有启用价':i.draft.length>1?' 多版本待核对':' 需核对有效期或班次'));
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
 const month=$('month').value;
 const action=renew?'续用至 '+monthDates(month).last:'启用采购价';
 const suppliers=new Set(choices.map(([i])=>i.supplier));
 if(!confirm(month+' · '+suppliers.size+' 家供应商，共 '+choices.length+' 条，确认'+action+'？'))return;
 busy=true;
 const panel=$('batch').closest('section');
 panel.inert=true;
 let done=0;
 try{
  const byKind=new Map();
  for(const entry of choices){
   const kind=entry[0].kind;
   if(!byKind.has(kind))byKind.set(kind,[]);
   byKind.get(kind).push(entry);
  }
  for(const [kind,entries] of byKind){
   for(let offset=0;offset<entries.length;offset+=100){
    const batch=entries.slice(offset,offset+100);
    $('receipt').textContent='正在处理'+modules[kind][0]+'，已完成 '+done+' / '+choices.length;
    await commitVersions(batch,renew);
    done+=batch.length;
   }
  }
  $('receipt').textContent=action+'完成，共 '+done+' 条。';
 }catch(error){
  $('receipt').textContent='已确认完成 '+done+' / '+choices.length+' 条。其余请核对刷新后的列表：'+error.message;
 }finally{
  try{await load();}finally{panel.inert=false;busy=false;}
 }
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
