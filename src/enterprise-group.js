import {cloudRequest} from './cloud.js';

export function enterpriseRecordUrl(kind,id) {
 return kind==='customer'?'/crm.html?company='+encodeURIComponent(id):'/index.html?supplier='+encodeURIComponent(id);
}

const roles=['母公司','子公司','分公司','同集团成员'];
const el=(tag,text)=>{const n=document.createElement(tag);if(text)n.textContent=text;return n;};
const rpc=(name,body)=>cloudRequest('rpc/'+name,{method:'POST',body:JSON.stringify(body)});
const ctl=(label,fn)=>{const b=el('button',label);b.type='button';b.className='secondary';b.addEventListener('click',fn);return b;};
const typeLabel=kind=>kind==='customer'?'客户':'供应商';
const same=(row,kind,id)=>row.kind===kind&&row.record_id===id;

export function installEnterpriseGroup() {
 const dialog=el('dialog'), heading=el('div'), title=el('h2'), body=el('div'), info=el('p');
 heading.className='dialog-heading';title.id='enterprise-group-title';dialog.className='enterprise-group-dialog';dialog.setAttribute('aria-labelledby',title.id);info.setAttribute('role','status');
 heading.append(title,ctl('关闭',()=>dialog.close()));dialog.append(heading,body,info);document.body.append(dialog);
 let version=0, active=null;
 dialog.addEventListener('close',()=>{version++;active=null;});
 const current=v=>dialog.open&&version===v;
 function field(label,node){const l=el('label',label);l.append(node);return l;}
 function input(len){const n=el('input');n.maxLength=len;return n;}
 function role(value){const s=el('select');roles.forEach(r=>s.append(new Option(r,r)));s.value=value;return s;}
 function error(e){return e.code==='23505'?'该档案已加入集团，请刷新核对；不会覆盖原关联。':'未能完成操作：'+e.message;}
 async function run(button,v,job){button.disabled=true;info.textContent='处理中…';try{await job();}catch(e){if(current(v))info.textContent=error(e);}finally{button.disabled=false;}}
 async function save(kind,id,group,memberRole,evidence,create=false) {
  await rpc('enterprise_group_add',{p_kind:kind,p_record:id,p_group:group,p_role:memberRole,p_evidence:evidence,p_create:create});
 }
 function recordLink(row){
  const a=el('a',row.name);a.href=enterpriseRecordUrl(row.kind,row.record_id);
  a.addEventListener('click',ev=>{
   if(ev.ctrlKey||ev.metaKey||ev.shiftKey||ev.altKey)return;
   const workspace=window.parent.eurasiagoWorkspace;
   if(workspace){ev.preventDefault();if(workspace.open(a.getAttribute('href')))dialog.close();}
  });
  return a;
 }
 async function load(v){
  const {kind,id}=active;
  body.replaceChildren();info.textContent='正在读取企业关联…';
  const rows=await rpc('enterprise_group_details',{p_kind:kind,p_record:id});
  if(!current(v))return;
  info.textContent='';
  const mine=rows.find(row=>same(row,kind,id));
  const group=mine?.group_name;
  if(group){
   body.append(el('h3',group));
   const list=el('ul');
   for(const row of rows){
    const line=el('li');
    line.append(same(row,kind,id)?el('strong',row.name+'（当前）'):recordLink(row),
     document.createTextNode(' · '+[row.member_role,typeLabel(row.kind),row.place].filter(Boolean).join(' · ')));
    if(row.evidence)line.append(el('small','　依据：'+row.evidence));
    list.append(line);
   }
   body.append(list);
   const ownRole=role(mine.member_role), ownEvidence=input(500);ownEvidence.value=mine.evidence;
   const own=el('details');own.append(el('summary','编辑本企业关联'),field('集团角色',ownRole),field('关联依据（选填）',ownEvidence));
   const update=ctl('保存角色和依据',()=>run(update,v,async()=>{
    await cloudRequest('enterprise_group_members?id=eq.'+mine.id,{method:'PATCH',body:JSON.stringify({member_role:ownRole.value,evidence:ownEvidence.value.trim()})});
    if(current(v))await load(v);
   }));
   const remove=ctl('解除本企业关联',()=>{if(!confirm('解除本企业与集团的关联？不会删除企业档案。'))return;run(remove,v,async()=>{
    await cloudRequest('enterprise_group_members?id=eq.'+mine.id,{method:'DELETE'});
    if(current(v))await load(v);
   });});
   own.append(update,remove);body.append(own);
  }else{
   const create=el('details'),name=input(120),r=role('同集团成员'),evidence=input(500);
   create.append(el('summary','新建集团'),field('集团名称',name),field('本企业角色',r),field('关联依据（选填）',evidence));
   const add=ctl('创建并加入',()=>run(add,v,async()=>{
    if(!name.value.trim()){info.textContent='请输入集团名称。';return;}
    await save(kind,id,name.value.trim(),r.value,evidence.value.trim(),true);if(current(v))await load(v);
   }));
   create.append(add);body.append(create);
  }
  const find=el('form'), q=input(120), picker=el('select'), r=role('同集团成员'),evidence=input(500), search=el('button','搜索'), resultsField=el('div');
  search.type='submit';q.type='search';q.required=true;q.minLength=2;
  find.append(field(group?'添加已有客户或供应商':'搜索已有集团成员',q),search);body.append(find,resultsField);
  let candidates=[];
  const add=ctl(group?'添加所选企业':'加入所选企业的集团',()=>run(add,v,async()=>{
   const row=candidates[Number(picker.value)];if(!row)return;
   if(group){
    await save(row.kind,row.record_id,group,r.value,evidence.value.trim());
   }else{
    const target=await rpc('enterprise_group_details',{p_kind:row.kind,p_record:row.record_id});
    const chosen=target.find(x=>same(x,row.kind,row.record_id));
    if(!current(v))return;
    if(!chosen||chosen.group_name!==row.group_name){info.textContent='该企业的集团已变更，请重新搜索。';return;}
    await save(kind,id,chosen.group_name,r.value,evidence.value.trim());
   }
   if(current(v))await load(v);
  }));
  find.addEventListener('submit',e=>{e.preventDefault(); const term=q.value.trim();resultsField.replaceChildren();candidates=[];
   if(term.length<2){info.textContent='请输入至少两个字符。';return;}
   run(search,v,async()=>{
    const found=await rpc('enterprise_group_find',{p_name:term});if(!current(v))return;
    candidates=found.filter(row=>!same(row,kind,id)&&(group?!row.group_name:!!row.group_name));
    info.textContent=candidates.length?'':'没找到符合条件的企业，请用更具体的名称搜索。';
    if(!candidates.length)return;
    picker.replaceChildren(new Option('请选择企业',''),...candidates.map((row,i)=>new Option([row.name,typeLabel(row.kind),row.place,row.group_name].filter(Boolean).join(' · '),String(i))));
    picker.onchange=()=>add.disabled=picker.value==='';add.disabled=true;
    resultsField.append(field('匹配企业',picker),field(group?'所选企业角色':'本企业角色',r),field('关联依据（选填）',evidence),add);
   });
  });
 }
 return function open(kind,id,name){
  active={kind,id};title.textContent='关联企业 · '+name;const v=++version;dialog.showModal();
  load(v).catch(e=>{if(current(v))info.textContent=error(e);});
 };
}
