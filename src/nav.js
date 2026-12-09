import {installLanguage} from './ui-language.js';
import {logout} from './cloud.js';
import {taskURL} from './workspace-model.js';
const embedded=window.parent!==window&&!!window.parent.eurasiagoWorkspace;
if(embedded){
 document.documentElement.classList.add('workspace-embedded');
 document.querySelector('form.hub-map-filters')?.addEventListener('submit',event=>{
  event.preventDefault();
  const data=new FormData(event.currentTarget),params=new URLSearchParams();
  const route=data.get('route'),place=data.get('place')?.trim();
  if(route&&route!=='all')params.set('route',route);
  if(place)params.set('place',place);
  window.parent.eurasiagoWorkspace.open('/logistics-map.html'+(params.size?'?'+params:''));
 });
 document.addEventListener('click',event=>{
  const anchor=event.target.closest('a[href]');
  if(!anchor||event.defaultPrevented||event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey||anchor.hasAttribute('download')||anchor.target&&anchor.target!=='_self')return;
  // Leave in-page anchors alone so expandable lists and editors keep working.
  if(anchor.getAttribute('href').startsWith('#'))return;
  const url=taskURL(anchor.href,location.origin);
  if(url){event.preventDefault();window.parent.eurasiagoWorkspace.open(url);}
 });
}
const overviewZoom=document.getElementById('hub-map-open');
overviewZoom?.addEventListener('click',async()=>{
 if(overviewZoom.dataset.opening)return;
 overviewZoom.dataset.opening='true';
 try{const {openHomeMap}=await import('./home-map-zoom.js');openHomeMap();}
 catch{const url='/logistics-map.html';if(embedded)window.parent.eurasiagoWorkspace.open(url);else location.assign(url);}
 finally{delete overviewZoom.dataset.opening;}
});
const pages=[
 {group:'首页',items:[['/hub.html','系统首页'],['/assistant.html','业务助手'],['/daily-dashboard.html','每日工作台']]},
 {group:'基础资料',items:[['/master-data.html','基础信息'],['/country-management.html','国家管理'],['/domestic-warehouses.html','国内仓库'],['/','供应商档案']]},
 {group:'成本中心',items:[['/cost.html','成本测算'],['/pricing.html','采购价格中心'],['/monthly-prices.html','月度价格维护'],['/sales-prices.html','官网销售发布']]},
 {group:'客户与邮件',items:[['/crm.html','客户资源'],['/inquiries.html','全部询价'],['/mail.html','邮件工作台'],['/inbox.html','邮件回复']]},
 {group:'获客渠道',items:[['/discovery.html','企业线索'],['/lead-map.html','地图获客'],['/exhibitions.html','展会与展商'],['/industry-resources.html','行业名录与资源'],['/customs-data.html','海关数据']]},
 {group:'运输管理',items:[['/orders.html','订单管理'],['/tracking.html','运踪与时效'],['/logistics-map.html','物流通道地图']]},
 {group:'知识中心',items:[['/knowledge.html','货代知识库']]}
];
const path=location.pathname==='/index.html'?'/':location.pathname;
const pricePages={'/overseas-delivery.html':['境外配送','境外配送成本'],'/trucking.html':['国内运输','国内拖车费'],'/container-rental.html':['集装箱与箱务','集装箱租箱价格'],'/pickup-rates.html':['国内运输','本地提货费'],'/rates.html':['国内运输','国内干线费'],'/rail-rates.html':['国际运输','铁路拼箱运费'],'/fcl-rail.html':['国际运输','整箱铁路运费']};
const customerView=new URLSearchParams(location.search).get('view');
const currentPath=path==='/crm.html'&&['key','peers'].includes(customerView)?`/crm.html?view=${customerView}`:path;
const activePath=pricePages[path]?'/pricing.html':path==='/crm.html'?'/crm.html':currentPath;
const header=document.querySelector('body>header');
if(header&&!embedded){
 const active=pricePages[path]?.[1]||pages.flatMap(x=>x.items).find(([href])=>href===currentPath)?.[1]||(path==='/crm.html'&&customerView==='key'?'重点客户':path==='/crm.html'&&customerView==='peers'?'同行客户':document.title);
 let saved={};try{saved=JSON.parse(localStorage.getItem('eurasiago-nav-groups')||'{}')||{};if(typeof saved!=='object'||Array.isArray(saved))saved={};}catch{}
 const link=(href,label)=>`<a href="${href}" ${(href===currentPath||path==='/crm.html'&&href==='/crm.html')?'aria-current="page"':''}>${label}</a>`;
 const items=section=>section.items.map(([href,label])=>{
  if(href!=='/pricing.html')return link(href,label);
  return `<details class="nav-subgroup" data-nav-group="采购价格中心" ${activePath===href||saved['采购价格中心']?'open':''}><summary>${label}</summary><div class="nav-children">${link(href,'价格库总览')}${Object.entries(pricePages).map(([url,info])=>link(url,info[1])).join('')}</div></details>`;
 }).join('');
 header.className='app-header';document.body.classList.add('has-sidebar');
 header.innerHTML=`<a class="app-brand" href="/hub.html"><span class="app-mark">E</span><span><b>国际物流管理系统</b><small>${active}</small></span></a><button class="nav-toggle" type="button" aria-expanded="false" aria-controls="system-directory" aria-label="展开系统目录">目录</button><nav id="system-directory" class="system-nav" aria-label="系统目录">${pages.map(section=>section.group==='首页'?`<div class="nav-home">${items(section)}</div>`:`<details class="nav-group" data-nav-group="${section.group}" ${section.items.some(([href])=>href===activePath)||saved[section.group]?'open':''}><summary>${section.group}</summary><div class="nav-children">${items(section)}</div></details>`).join('')}</nav>`;
 if(path!=='/workspace.html'){const signout=document.createElement('button');signout.type='button';signout.className='nav-signout';signout.textContent='退出登录';signout.addEventListener('click',async()=>{if(window.eurasiagoWorkspace?.beforeLogout&&!window.eurasiagoWorkspace.beforeLogout())return;signout.disabled=true;try{await logout();}catch{location.replace('/login.html');}});header.querySelector('.system-nav').append(signout);}
 const toggle=header.querySelector('.nav-toggle'),nav=header.querySelector('.system-nav');
 function close(){toggle.setAttribute('aria-expanded','false');toggle.setAttribute('aria-label','展开系统目录');nav.classList.remove('open');}
 toggle.addEventListener('click',()=>{const open=toggle.getAttribute('aria-expanded')!=='true';toggle.setAttribute('aria-expanded',String(open));toggle.setAttribute('aria-label',open?'收起系统目录':'展开系统目录');nav.classList.toggle('open',open);});
 header.addEventListener('keydown',event=>{if(event.key==='Escape'){close();toggle.focus();}});
 nav.addEventListener('click',event=>{if(event.target.closest('a'))close();});
 for(const group of nav.querySelectorAll('details'))group.addEventListener('toggle',()=>{saved[group.dataset.navGroup]=group.open;try{localStorage.setItem('eurasiago-nav-groups',JSON.stringify(saved));}catch{}});
}
if(pricePages[path]){const context=document.createElement('nav');context.className='price-breadcrumb';context.setAttribute('aria-label','当前位置');context.innerHTML=`<a href="/pricing.html">采购价格中心</a><span> / </span><span>${pricePages[path][0]}</span><span> / </span><span>${pricePages[path][1]}</span>`;document.querySelector('main')?.prepend(context);}


installLanguage();
if(['/fcl-rail.html','/overseas-delivery.html','/trucking.html','/container-rental.html'].includes(path))import('./master-data-picker.js').then(m=>m.installMasterPickers());
