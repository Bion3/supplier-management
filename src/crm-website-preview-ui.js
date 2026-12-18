import {crmWebsiteCandidates,websiteForPreview} from './crm-website-enrichment.js';
import {appRequest} from './cloud.js';

const labels={found:'找到候选',checked:'已检查 · 暂无新增',review:'待核对',no_website:'缺官网',failed:'可重试',complete:'资料已齐'};
function create(tag,text){const node=document.createElement(tag);node.textContent=text??'';return node;}
function link(title,url){const a=create('a',title);a.href=url;a.target='_blank';a.rel='noopener noreferrer';return a;}
function button(title,fn){const b=create('button',title);b.type='button';b.className='secondary';b.onclick=fn;return b;}
export function installCrmWebsitePreview({selected,notice,request=appRequest}){
 const $=id=>document.getElementById(id),dlg=$('crm-website-preview');
 let generation=0;
 function open(companies){
  if(!companies.length)return;
  const version=++generation,results=$('crm-website-preview-results'),status=$('crm-website-preview-status'),run=$('crm-website-preview-run');
  status.textContent='';run.disabled=false;results.replaceChildren();
  const rows=companies.slice(0,50).map(c=>{
   const hints=crmWebsiteCandidates(c),record=create('article'),heading=create('h3',c.company_name),meta=create('p',c.region||''),body=create('div'),output=create('div'),manual=create('div');
   record.className='contact-card';meta.hidden=!c.region;
   const site=create('input');site.type='text';site.inputMode='url';site.maxLength=500;site.placeholder='核对后填写官网';site.value=websiteForPreview(c)||'';
   const label=create('label','官网地址');label.append(site);
   for(const hint of hints){const p=create('p');p.append(link(hint.url,hint.url),document.createTextNode(' · '+hint.source));body.append(p);}
   if(!hints.length||!site.value){
    const query=new URL('https://www.google.com/search');query.searchParams.set('q',[c.company_name,c.region,'official website'].filter(Boolean).join(' '));
    body.append(link('按公司名和地区查找官网',query.href),create('p','先核对公司全称、地址或注册号，再粘贴官网。'));
   }
   const action=button('核查这一家',()=>inspect(row,site.value.trim()));
   manual.append(label,action);record.append(heading,meta,body,manual,output);results.append(record);
   const row={c,site,action,output,known:!!site.value,busy:false,state:''};return row;
  });
  if(companies.length>50)status.textContent='本次只预览前 50 家。';
  const t=$('crm-website-preview-title');t.textContent='补全客户资料 · '+rows.length+' 家';
  async function inspect(row,override=''){
   if(row.busy||row.state==='found'||row.state==='checked'||row.state==='complete')return;
   row.busy=true;row.action.disabled=true;row.output.replaceChildren(create('p','正在检查官网…'));
   try{
    const data=await request('/api/lead-enrich',{method:'POST',body:JSON.stringify({action:'preview-crm-website',company_id:row.c.id,...(override?{website:override}:{})})});
    if(version!==generation)return;
    row.state=data.state;
    row.output.replaceChildren(create('p',[labels[data.state]||data.state,data.reason].filter(Boolean).join('：')));
    if(data.state==='review')for(const item of data.candidates||[]){
     const p=create('p',item.source+'：');p.append(link(item.url,item.url));row.output.append(p);
    }
    for(const item of data.contacts||[]){
     const p=create('p',item.channel+'：'+item.value+' · ');
     p.append(link('官网出处',item.source));row.output.append(p);
    }
   }catch(error){
    if(version===generation){row.state='failed';row.output.replaceChildren(create('p','可重试：'+error.message));}
   }finally{row.busy=false;row.action.disabled=false;}
  }
  run.onclick=async()=>{
   const pending=rows.filter(r=>!r.busy&&!r.state);
   if(!pending.length){status.textContent='本轮已检查。待核对的客户可逐家确认官网。';return;}
   run.disabled=true;let done=0;
   status.textContent='正在核查 '+pending.length+' 家客户…';
   async function worker(){while(version===generation&&pending.length){const row=pending.shift();await inspect(row);done++;}}
   await Promise.all(Array.from({length:Math.min(3,pending.length)},worker));
   if(version===generation){status.textContent='已处理 '+done+' 家；找到候选 '+rows.filter(r=>r.state==='found').length+' 家，需重试 '+rows.filter(r=>r.state==='failed').length+' 家。未写入资料。';run.disabled=false;}
  };
  if(!dlg.open)dlg.showModal();
 }
 $('crm-website-preview-selected').onclick=async()=>{try{open(await selected());}catch(error){(notice||$('notice')).textContent=error.message;}};
 dlg.addEventListener('close',()=>{generation++;});
 return {open};
}
