import {currentUser,cloudRequest,syncAuthShell} from './cloud.js';
import {auditFieldLabel,auditOperationLabel,auditValue,auditDate,auditTime,auditRequest} from './data-audit-model.js';
const $=id=>document.getElementById(id);
let generation=0,controller=null,rows=[],hasMore=false,nextBefore=null,stack=[null],page=0,applied=null;
function defaults(){
 const now=new Date();$('audit-from').value=auditDate(new Date(now.getTime()-6*86400000));$('audit-to').value=auditDate(now);
 for(const id of ['audit-module','audit-operation','audit-actor','audit-query'])$(id).value='';
}
function filters(){return {from:$('audit-from').value,to:$('audit-to').value,module:$('audit-module').value,operation:$('audit-operation').value,actor:$('audit-actor').value,query:$('audit-query').value};}
function cell(text){const td=document.createElement('td');td.textContent=text??'—';return td;}
function small(text){const el=document.createElement('small');el.className='audit-meta';el.textContent=text;return el;}
function render(){
 const tbody=$('audit-rows');tbody.replaceChildren();
 for(const row of rows){
  const tr=document.createElement('tr'),action=cell(''),badge=document.createElement('span');badge.className='audit-op';badge.dataset.op=row.operation;badge.textContent=auditOperationLabel(row.operation);action.append(badge);
  const obj=cell(row.record_label||row.table_name);obj.append(small(row.record_key||'—'));if(row.parent_key)obj.append(small('关联 '+row.parent_key));
  const fields=row.changed_fields||[],fieldCell=cell(fields.slice(0,4).map(auditFieldLabel).join('、'));if(fields.length>4)fieldCell.append(small('另 '+(fields.length-4)+' 项'));
  const batch=cell(row.batch_id),detail=cell(''),button=document.createElement('button');button.className='secondary';button.type='button';button.textContent='查看';button.onclick=()=>openDetail(row);detail.append(button);
  tr.append(cell(auditTime(row.occurred_at)),cell(row.actor_label),cell(row.module),action,obj,fieldCell,batch,detail);tbody.append(tr);
 }
 $('audit-page').textContent='第 '+(page+1)+' 页 · 本页 '+rows.length+' 条';$('audit-prev').disabled=page===0;$('audit-next').disabled=!hasMore;
}
function openDetail(row){
 $('audit-detail-meta').textContent=[auditTime(row.occurred_at),row.actor_label,row.module,auditOperationLabel(row.operation),row.record_label||row.record_key,'批次 '+row.batch_id].filter(Boolean).join(' · ');
 const body=$('audit-detail-rows');body.replaceChildren();
 for(const k of row.changed_fields||[]){const tr=document.createElement('tr');tr.append(cell(auditFieldLabel(k)),cell(auditValue(row.before_values?.[k])),cell(auditValue(row.after_values?.[k])));body.append(tr);}
 $('audit-detail').showModal();
}
async function load(reset=false){
 if(!currentUser()){syncAuthShell();return;}
 if(reset){applied=filters();page=0;stack=[null];}
 if(!applied)applied=filters();
 let request;
 try{request=auditRequest(applied,stack[page]);}catch(e){$('audit-notice').textContent=e.message;return;}
 controller?.abort();controller=new AbortController();const seq=++generation;
 $('audit-prev').disabled=$('audit-next').disabled=true;$('audit-notice').textContent='正在查询变更日志…';
 try{
  const data=await cloudRequest('rpc/freight_data_audit_page',{method:'POST',signal:controller.signal,body:JSON.stringify(request)});
  if(seq!==generation)return;
  if(!Array.isArray(data?.rows))throw Error('日志结果不完整');
  rows=data.rows;hasMore=data.has_more===true;nextBefore=data.next_before_id;
  const actor=$('audit-actor'),previous=actor.value;actor.replaceChildren(new Option('全部操作人',''),new Option('后台 / 系统','system'));
  for(const a of data.actors||[])actor.append(new Option(a.label,a.id));actor.value=previous;
  render();$('audit-notice').textContent=rows.length?'已加载变更记录。':'暂无匹配日志。日志从启用后开始记录，不追溯补造历史。';
 }catch(e){
  if(seq!==generation||e.name==='AbortError')return;
  rows=[];hasMore=false;nextBefore=null;render();$('audit-notice').textContent='读取失败：'+e.message;
 }
}
defaults();syncAuthShell();
$('audit-filters').onsubmit=e=>{e.preventDefault();void load(true);};
$('audit-refresh').onclick=()=>void load(true);
$('audit-clear').onclick=()=>{defaults();void load(true);};
$('audit-prev').onclick=()=>{if(page){page--;void load();}};
$('audit-next').onclick=()=>{if(hasMore&&nextBefore){stack=stack.slice(0,page+1);stack.push(nextBefore);page++;void load();}};
$('audit-close').onclick=()=>$('audit-detail').close();
if(currentUser())void load(true);
