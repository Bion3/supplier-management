import {installSupplierInlineMail,openSupplierInlineMail,updateSupplierMailBar,supplierMailSelected,setSupplierMailSelected,clearSupplierMailSelection} from './supplier-inline-mail.js';
import {supplierMailURL} from './supplier-mail.js';
import {validEmail} from './mail-model.js';
import {installEnterpriseGroup} from './enterprise-group.js';
import {loadCountryCatalog} from './country-loader.js';
await loadCountryCatalog();
import {regions,countries,countryInfo,countryLabel,normalizeCountry,supplierRegion} from './supplier-geography.js';
import {addPagerAfter} from './pagination.js';
import {login,logout,currentUser,supplierPage,supplierSummary,saveSupplier,syncAuthShell} from './cloud.js';
import {categories,validateSupplier,statuses} from './suppliers.js';
const openEnterpriseGroup=installEnterpriseGroup();
const $ = id => document.getElementById(id);
const linkedSupplier=new URLSearchParams(location.search).get('supplier');
let supplierFocus=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(linkedSupplier||'')?linkedSupplier:'';
let suppliers = [], editingId = null,page=1,activeCategory='';
let summary=[],total=0,requestId=0,summaryId=0,hasPage=false,hasSummary=false,searchTimer;
function option(value,label=value) {const o=document.createElement('option');o.value=value;o.textContent=label;return o;}
for(const region of regions) { $('region-filter').append(option(region)); $('supplier-form').elements.namedItem('region').append(option(region)); }
for(const [country,label] of countries) $('supplier-countries').append(option(country,label));
function updateCountryFilter() {
 const previous=$('country-filter').value, region=$('region-filter').value;
 const values=[...new Set(summary.filter(s=>!region||supplierRegion(s)===region).map(s=>normalizeCountry(s.country)).filter(Boolean))].sort((a,b)=>countryLabel(a).localeCompare(countryLabel(b),'zh-CN'));
 $('country-filter').replaceChildren(option('','全部国家'),...values.map(value=>option(value,countryLabel(value))));
 $('country-filter').value=values.includes(previous)?previous:'';
}
const cityKey=value=>{const name=String(value??'').trim();return name?'city:'+name.toLowerCase():'missing';};
function withinGeography(s,region,country) {
 return (!region||supplierRegion(s)===region)&&(!country||normalizeCountry(s.country)===country);
}
function updateCityFilter(){
 const field=$('city-filter'),previous=field.value,region=$('region-filter').value,country=$('country-filter').value;
 const cities=new Map();
 for(const row of summary){
  if(!withinGeography(row,region,country))continue;
  const key=cityKey(row.city);
  if(!cities.has(key))cities.set(key,String(row.city??'').trim()||'城市未填写');
 }
 const sorted=[...cities].sort(([a,al],[b,bl])=>Number(a==='missing')-Number(b==='missing')||al.localeCompare(bl,'zh-CN'));
 field.replaceChildren(option('','全部城市'),...sorted.map(([key,name])=>option(key,name)));
 field.value=cities.has(previous)?previous:'';
}
const pager=addPagerAfter($('empty'),'supplier',(value)=>{page=value;loadPage();});
function categoryButton(label,value,count) {
 const button=document.createElement('button');button.type='button';button.className='category-filter';button.dataset.category=value;
 button.setAttribute('aria-pressed',String(activeCategory===value));button.textContent=`${label} ${count}`;
 button.addEventListener('click',()=>{activeCategory=value;page=1;loadPage();});return button;
}
function renderCategoryFilters() {
 const counts=new Map(categories.map(category=>[category,summary.filter(s=>s.category===category).length]));
 $('category-filters').replaceChildren(categoryButton('全部','',summary.length),...categories.filter(category=>counts.get(category)>0).map(category=>categoryButton(category,category,counts.get(category))));
}
function literal(value){return '"'+value.replace(/\\/g,'\\\\').replace(/"/g,'\\"')+'"';}
function buildQuery(){
 const sort=$('sort-filter').value,order={name:'company_name.asc',country:'country.asc,city.asc',category:'supplier_type.asc,company_name.asc'}[sort]||'created_at.desc';
 const params=new URLSearchParams({select:'*',order:order+',id.asc',limit:String(pager.size),offset:String((page-1)*pager.size)});
 if(supplierFocus){params.set('id','eq.'+supplierFocus);return params;}
 const conditions=[],region=$('region-filter').value,country=$('country-filter').value,city=$('city-filter').value,q=$('search').value.trim();
 if(activeCategory==='其他')conditions.push('or(supplier_type.eq.其他,supplier_type.is.null,supplier_type.eq."")');
 else if(activeCategory)params.set('supplier_type','eq.'+activeCategory);
 const status=$('filter').value;
 if(status===statuses[0])conditions.push('or(status.eq.pending,status.is.null)');
 if(status===statuses[1])params.set('status','eq.active');
 if(status===statuses[2])params.set('status','in.(inactive,blacklisted)');
 function geography(predicate){
  const pairs=new Map();
  for(const row of summary.filter(predicate)){
   const raw=row.country,area=row.region;
   if(!pairs.has(raw))pairs.set(raw,new Set());
   pairs.get(raw).add(area);
  }
  const clauses=[];
  for(const [raw,areas] of pairs){
   const match=raw?'country.eq.'+literal(raw):'or(country.is.null,country.eq."")';
   if(countryInfo(raw)?.[2]||!region&&!q){clauses.push(match);continue;}
   const alternatives=[...areas].map(v=>v?'region.eq.'+literal(v):'or(region.is.null,region.eq."")');
   clauses.push('and('+match+',or('+alternatives.join(',')+'))');
  }
  return clauses;
 }
 if(region||country){
  const places=geography(s=>(!region||supplierRegion(s)===region)&&(!country||normalizeCountry(s.country)===country));
  if(!places.length)return null;
  conditions.push('or('+places.join(',')+')');
 }
 if(city){
  const matches=[...new Set(summary.filter(row=>withinGeography(row,region,country)&&cityKey(row.city)===city).map(row=>row.city||''))];
  if(!matches.length)return null;
  const values=matches.filter(Boolean).map(literal);
  if(city==='missing'){
   const blank=['city.is.null','city.eq.""'];
   if(values.length)blank.push('city.in.('+values.join(',')+')');
   conditions.push('or('+blank.join(',')+')');
  }else params.set('city','in.('+values.join(',')+')');
 }
 if(q){
  const pattern=literal('%'+q.replace(/[\\%_]/g,'\\$&')+'%');
  const fields=['company_name','contact_name','main_routes','supplier_type','phone','email','city'];
  const clauses=fields.map(f=>f+'.ilike.'+pattern);
  clauses.push(...geography(s=>[countryLabel(s.country),supplierRegion(s)].some(v=>v&&v.toLowerCase().includes(q.toLowerCase()))));
  conditions.push('or('+clauses.join(',')+')');
 }
 if(conditions.length)params.set('and','('+conditions.join(',')+')');
 return params;
}
async function loadPage(){
 const id=++requestId,user=currentUser()?.id;
 if(!user)return;
 try{
  const params=buildQuery(),result=params?await supplierPage(params):{rows:[],total:0};
  if(id!==requestId||currentUser()?.id!==user)return;
  const last=Math.max(1,Math.ceil(result.total/pager.size));
  if(page>last){page=last;return loadPage();}
  suppliers=result.rows;total=result.total;hasPage=true;
  render();$('add').disabled=false;$('notice').textContent=supplierFocus?'已定位指定供应商。点击清除筛选返回全部。':'供应商列表已更新。';
 }catch(error){
  if(id!==requestId||currentUser()?.id!==user)return;
  $('notice').textContent=(hasPage?'刷新失败，保留上次列表。':'读取失败。')+error.message+' 请点击刷新重试。';
  $('empty').hidden=true;
 }
}
async function loadCloud(){
 const id=++summaryId,user=currentUser()?.id;
 const firstPage=loadPage();
 if(supplierFocus)return firstPage;
 try{
  const data=await supplierSummary();
  if(id!==summaryId||currentUser()?.id!==user)return;
  summary=data;hasSummary=true;updateCountryFilter();updateCityFilter();render();
  if($('region-filter').value||$('country-filter').value||$('city-filter').value||$('search').value.trim())await loadPage();
 }catch(error){
  await firstPage;
  if(id===summaryId&&currentUser()?.id===user)$('notice').textContent+=' 分类统计更新失败，可点击刷新重试。';
 }
}
function authUI() {syncAuthShell();}
$('login-form').addEventListener('submit',async event=>{event.preventDefault();const button=event.currentTarget.querySelector('button');button.disabled=true;try {await login($('login-email').value,$('login-password').value);$('login-password').value='';authUI();await loadCloud();}catch(error){$('login-error').textContent=error.message;}finally{button.disabled=false;}});
$('logout').addEventListener('click',async()=>{++requestId;++summaryId;clearTimeout(searchTimer);try{await logout();}catch{}suppliers=[];summary=[];total=0;hasPage=false;hasSummary=false;clearSupplierMailSelection();render();authUI();});
$('refresh').addEventListener('click',loadCloud);
function cell(text) { const td = document.createElement('td'); td.textContent = text; return td; }
function selectableSupplier(s){return !!supplierMailURL(s.id)&&validEmail(s.email)&&s.status!=='暂停合作';}
const selectablePage=()=>suppliers.filter(selectableSupplier).map(s=>s.id);
function linkSupplierMail(link,id){
 link.addEventListener('click',event=>{
  if(event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
  event.preventDefault();
  try{openSupplierInlineMail([id]);}catch(error){$('notice').textContent=error.message;}
 });
}
function render() {
  $('total').textContent=hasSummary?summary.length:'—';
  $('active').textContent=hasSummary?summary.filter(s=>s.status==='合作中').length:'—';
  $('pending').textContent=hasSummary?summary.filter(s=>s.status==='待评估').length:'—';
  if(hasSummary)renderCategoryFilters();else $('category-filters').replaceChildren();
  $('count').textContent=hasPage?'匹配 '+total+' 家':'';
  const filters=[activeCategory,$('region-filter').value,$('country-filter').selectedOptions[0]?.textContent,$('city-filter').selectedOptions[0]?.textContent,$('filter').value,$('search').value&&`搜索“${$('search').value}”`].filter(value=>value&&!String(value).startsWith('全部'));
  $('filter-summary').textContent=filters.length?filters.join(' · '):'全部供应商';
  $('rows').replaceChildren();
  pager.update(total,page);updateSupplierMailBar(selectablePage());
  for (const s of suppliers) {
    const tr = document.createElement('tr');tr.setAttribute('role','row');
    const name = cell('');name.className='supplier-name';
    const identity=document.createElement('div');identity.className='supplier-identity';
    if(selectableSupplier(s)){
      const box=document.createElement('input');box.type='checkbox';box.checked=supplierMailSelected(s.id);box.setAttribute('aria-label','选择 '+s.name);
      box.addEventListener('change',()=>{try{setSupplierMailSelected(s.id,box.checked);}catch(error){box.checked=false;$('notice').textContent=error.message;}updateSupplierMailBar(selectablePage());});identity.append(box);
    }
    const nameLabel=document.createElement('span');nameLabel.textContent=s.name;identity.append(nameLabel);name.append(identity);
    if(s.routes?.trim()){const route=document.createElement('small');route.textContent=s.routes.trim();route.title=s.routes.trim();name.append(route);}
    const contact=cell(s.contact||(!s.phone?'—':'')),email=cell(s.email||'—');
    contact.className='supplier-contact';email.className='supplier-email';email.title=s.email||'';
    const mailURL=supplierMailURL(s.id);
    if(mailURL&&validEmail(s.email)&&s.status!=='暂停合作'){
      const link=document.createElement('a');link.textContent=s.email;link.href=mailURL;linkSupplierMail(link,s.id);link.setAttribute('aria-label',s.email+'，给 '+s.name+' 写邮件');email.replaceChildren(link);
    }
    if(s.phone){const link=document.createElement('a');link.className='supplier-phone';link.textContent=s.phone;link.href='tel:'+s.phone.replace(/[^+0-9]/g,'');contact.append(link);}
    const status=cell(''),badge=document.createElement('span');status.className='supplier-state';badge.className=`badge supplier-status ${{'合作中':'active','待评估':'pending','暂停合作':'paused'}[s.status]||'paused'}`;badge.textContent=s.status;status.append(badge);
    const action=cell(''),actions=document.createElement('div');action.className='supplier-action-cell';actions.className='supplier-row-actions';action.append(actions);
    if(mailURL&&validEmail(s.email)&&s.status!=='暂停合作'){
      const link=document.createElement('a');link.className='secondary supplier-compose-link';link.textContent='写邮件';link.href=mailURL;linkSupplierMail(link,s.id);link.setAttribute('aria-label','给 '+s.name+' 写邮件');actions.append(link);
    }
    const button=document.createElement('button');button.type='button';button.className='secondary';button.textContent='编辑';button.setAttribute('aria-label','编辑 '+s.name);button.addEventListener('click',()=>openEditor(s));actions.append(button);
    const groupButton=document.createElement('button');groupButton.type='button';groupButton.className='secondary supplier-association';groupButton.textContent='关联';groupButton.title='关联企业';groupButton.setAttribute('aria-label','关联企业 '+s.name);groupButton.addEventListener('click',()=>openEnterpriseGroup('supplier',s.id,s.name));actions.append(groupButton);
    const category=cell(''),categoryBadge=document.createElement('span');category.className='supplier-category-cell';categoryBadge.className='category-badge';categoryBadge.textContent=s.category||'其他';category.append(categoryBadge);
    const country=countryLabel(s.country),city=s.city?.trim(),region=supplierRegion(s);
    const location=cell([country,city].filter(Boolean).join(' · ')||region||'—');
    location.className='supplier-place';
    if(region&&(country||city)){const meta=document.createElement('small');meta.textContent=region;location.append(meta);}
    const cells=[name,category,location,contact,email,status,action];for(const td of cells)td.setAttribute('role','cell');
    tr.append(...cells);$('rows').append(tr);
  }
  $('empty').hidden = !hasPage || suppliers.length > 0;
  $('empty').textContent = summary.length || !hasSummary ? '没有匹配的供应商，请调整搜索条件。' : '暂无供应商，点击“新增供应商”开始录入。';
}
function openEditor(s) {
  editingId = s?.id ?? null; $('supplier-form').reset(); $('form-error').textContent = '';
  $('form-title').textContent = s ? '编辑供应商' : '新增供应商';
  if(s) for(const [key, value] of Object.entries(s)) { const field = $('supplier-form').elements.namedItem(key); if(field) field.value = value; }
  $('supplier-form').elements.namedItem('region').value=s?supplierRegion(s):'';
  $('editor').showModal();
}
$('add').addEventListener('click', () => openEditor());
for(const id of ['close','cancel']) $(id).addEventListener('click', () => $('editor').close());
$('region-filter').addEventListener('change',()=>{page=1;updateCountryFilter();updateCityFilter();loadPage();});
$('clear-supplier-filters').addEventListener('click',()=>{const wasFocused=!!supplierFocus;supplierFocus='';if(wasFocused){const url=new URL(location.href);url.searchParams.delete('supplier');history.replaceState(null,'',url);}for(const id of ['search','filter','region-filter','country-filter','city-filter'])$(id).value='';$('sort-filter').value='newest';activeCategory='';page=1;updateCountryFilter();updateCityFilter();if(wasFocused)loadCloud();else loadPage();});
$('supplier-form').elements.namedItem('country').addEventListener('change',event=>{const info=countryInfo(event.target.value);$('supplier-form').elements.namedItem('region').value=info?.[2]||'';});
for(const id of ['search','filter','country-filter','city-filter','sort-filter'])$(id).addEventListener(id==='search'?'input':'change',()=>{page=1;if(id==='search'){clearTimeout(searchTimer);searchTimer=setTimeout(loadPage,250);}else {if(id==='country-filter')updateCityFilter();loadPage();}});
$('supplier-form').addEventListener('submit', async event => {
 event.preventDefault();const button=event.currentTarget.querySelector('[type=submit]');button.disabled=true;
 try {
  const data=validateSupplier(Object.fromEntries(new FormData(event.currentTarget)));
  await saveSupplier(data,editingId);
  $('editor').close();await loadCloud();
 } catch(error) {$('form-error').textContent=error.message;} finally {button.disabled=false;}
});
installSupplierInlineMail(render,selectablePage);render();authUI();if(currentUser())loadCloud();
