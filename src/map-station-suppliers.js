import {cloudRequest} from './cloud.js';

const goal=50,pageSize=10;
const words={
 '地区供应商':'Local suppliers','加载中…':'Loading…','加载失败':'Could not load','重试':'Retry','待评估':'Candidate','合作中':'Active supplier',
 '客户资源':'CRM candidate','供应商库':'Supplier directory','展商档案':'Exhibitor record','公开来源':'Public source',
 '暂无有地区依据的供应商':'No suppliers with documented local coverage',
 '更多':'Show more','关联物流通道':'Related routes','收起':'Show less','查看依据':'View source','已核实资料':'Evidence checked','站点服务':'Confirmed station service','当地据点':'Local operating location'
};
const labels={supplier:'供应商库',crm:'客户资源',exhibitor:'展商档案',public:'公开来源'};
const cache=new Map();
function load(station){
 if(cache.has(station))return cache.get(station);
 const pending=cloudRequest('rpc/freight_map_station_suppliers',{
  method:'POST',body:JSON.stringify({p_station:station})
 }).then(value=>{
  if(!value||!Number.isInteger(value.total)||value.total<0||!Number.isInteger(value.verified_total)||value.verified_total<0||value.verified_total>value.total||!Array.isArray(value.rows))throw Error('Invalid response');
  return value;
 }).catch(error=>{cache.delete(station);throw error;});
 if(cache.size>=30)cache.delete(cache.keys().next().value);
 cache.set(station,pending);
 return pending;
}
function node(tag,label){const el=document.createElement(tag);if(label)el.textContent=label;return el;}
function link(label,href,newTab=false){
 const a=node('a',label);a.href=href;
 if(newTab){a.target='_blank';a.rel='noopener noreferrer';}
 return a;
}
function localProfile(row){
 if(row.source_kind==='supplier'&&row.record_id)return '/index.html?'+new URLSearchParams({supplier:row.record_id});
 if(['crm','exhibitor'].includes(row.source_kind)&&row.record_id)return '/crm.html?'+new URLSearchParams({company:row.record_id});
 return '';
}
export function stationSupplierPanel(station,language){
 const en=language==='en',tr=label=>en?(words[label]||label):label;
 const panel=node('section');panel.className='map-suppliers';
 const heading=node('h3',tr('地区供应商')),summary=node('p');summary.setAttribute('role','status');panel.append(heading,summary);
 const body=node('div');panel.append(body);
 const run=async()=>{
  summary.textContent=tr('加载中…');body.replaceChildren();
  try{
   const {total,verified_total,rows}=await load(station);
   if(!panel.isConnected)return;
   const missing=Math.max(0,goal-verified_total);
   const pending=total-verified_total;
   summary.textContent=en?`Evidence checked ${verified_total}/${goal} · ${pending} to review${missing?' · '+missing+' short':''}`:
    `已核实资料 ${verified_total}/${goal} 家 · 待核实 ${pending} 家${missing?' · 还差 '+missing+' 家':''}`;
   if(!rows.length){body.append(node('p',tr('暂无有地区依据的供应商')));return;}
   let limit=pageSize;
   const list=node('ul');list.className='map-supplier-list';body.append(list);
   const more=node('button');more.type='button';more.className='secondary';
   function render(){
    list.replaceChildren();
    for(const row of rows.slice(0,limit)){
     const item=node('li'),profile=localProfile(row);
     item.append(profile?link(row.name,profile):node('strong',row.name));
     const meta=node('small',[tr(labels[row.source_kind]||'待评估'),row.service,row.locality].filter(Boolean).join(' · '));
     const state=node('span',tr(row.state==='active'?'合作中':'待评估'));state.className='map-supplier-state'+(row.state==='active'?' active':'');
     meta.append(' ',state);
     if(row.evidence_verified){
      const verified=node('span',tr(row.evidence_scope==='local'?'当地据点':'站点服务'));verified.className='map-supplier-state active';
      meta.append(' ',verified);
     }
     item.append(meta);
     if(typeof row.evidence_url==='string'&&/^https:\/\//i.test(row.evidence_url))item.append(link(tr('查看依据'),row.evidence_url,true));
     list.append(item);
    }
    more.hidden=rows.length<=pageSize;
    more.textContent=tr(limit>=rows.length?'收起':'更多');
   }
   more.onclick=()=>{limit=limit>=rows.length?pageSize:Math.min(rows.length,limit+pageSize);render();};
   body.append(more);render();
  }catch{
   if(!panel.isConnected)return;
   summary.textContent=tr('加载失败');
   const retry=node('button',tr('重试'));retry.type='button';retry.className='secondary';retry.onclick=run;body.append(retry);
  }
 };
 void run();
 return panel;
}
