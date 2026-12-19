import {createMapPlaceLookup,mapTaskLocationMatches,standardMapPoint} from './lead-map-location.js';
import {MAP_LEAD_FIELDS,mapJobLeadQuery,inMapJobArea,mapJobMatches,jobResultSnapshot,jobProgressText} from './lead-map-collection.js';
import {contactOutcomeLabels} from './lead-enrich-outcomes.js';
import {openAcquisitionMail} from './mail-acquisition.js';
import {installContactProgress} from './contact-progress.js';
import {cloudRequest,currentUser,appRequest} from './cloud.js';
import {distance,normalize,parseGeoText,classify,contactChannels,contactPriority,contactFilterMatches,matchesIndustryKeyword} from './lead-map-model.js';
const $=id=>document.getElementById(id);const contactProgress=installContactProgress('map:'+(currentUser()?.id||'guest'));
const progressNames=new Map();
const progressName=id=>dbRows.find(r=>r.dbId===id)?.name||progressNames.get(id)||'企业 '+String(id).slice(0,8);
async function loadProgressNames(jobs){try{const list=await cloudRequest('lead_discovery_leads?select=id,company_name&id=in.'+encodeURIComponent('('+jobs.map(j=>j.lead_id).join(',')+')'));for(const row of list)progressNames.set(row.id,row.company_name);}catch{}}
function mapProgressBatch(batch){contactProgress.begin('本组：'+batch.map(j=>progressName(j.lead_id)).join('、')+'（依次处理）');}
function mapProgressResult(result){for(const r of result.results||[])contactProgress.finish({name:progressName(r.lead_id||r.id),added:r.added,pages:r.checked_pages,error:r.status==='failed'?r.error||'官网读取失败':'',skipped:r.status==='skipped',reason:r.reason||''});}
const CITIES={hamburg:{name:'Hamburg',country:'Germany',center:[53.5511,9.9937]},rotterdam:{name:'Rotterdam',country:'Netherlands',center:[51.9244,4.4777]},duisburg:{name:'Duisburg',country:'Germany',center:[51.4344,6.7623]},warsaw:{name:'Warsaw',country:'Poland',center:[52.2297,21.0122]},budapest:{name:'Budapest',country:'Hungary',center:[47.4979,19.0402]}};
let center=CITIES.hamburg.center.slice(),radius=50,dbRows=[],fileRows=[],rows=[],page=1,activeId=null,taskCountry='Germany',taskCity='Hamburg';
const chosen=new Set(),selectedVerify=new Set(),PAGE_SIZE=20;
let knownTasks=[],mapPointLocation=null,locationRequest=0,collectionSubmitting=false;
const lookupMapPlace=createMapPlaceLookup(),citySelect=$('map-custom-city');
function currentMapPlace(){
 const preset=CITIES[$('map-city').value];
 if(preset)return preset;
 if(!mapPointLocation||!citySelect.value)return null;
 const city=mapPointLocation.nearby[Number(citySelect.value)];
 if(!city)return null;
 const country=mapPointLocation.country;
 return {name:city.city,country:country.canonical_name||country.name_en,countryCode:country.iso2,region:city.region};
}
function syncMapCollect(){ $('map-collect').disabled=collectionSubmitting||!currentMapPlace(); }
function setPointLocation(country,nearby=[],message=''){
 mapPointLocation=country?{country,nearby}:null;
 citySelect.replaceChildren();
 for(const [i,city] of nearby.entries())citySelect.append(new Option(city.city+(city.km>=1?' · '+Math.round(city.km)+' km':''),String(i)));
 if(!nearby.length)citySelect.append(new Option('暂无可选城市',''));
 citySelect.disabled=!nearby.length;
 $('map-custom-country').textContent=country?country.name_zh+' / '+country.name_en:'未识别';
 $('map-location-status').textContent=message;
 showLocationDetails();
 syncMapCollect();
}
function showLocationDetails(){
 const current=currentMapPlace(),country=mapPointLocation?.country;
 if(country&&current)$('map-custom-country').textContent=[country.name_zh+' / '+country.name_en,current.region].filter(Boolean).join(' · ');
}
async function chooseMapPoint(lat,lng){
 const point=standardMapPoint(lat,lng);if(!point)return;
 const request=++locationRequest;
 center=point;$('map-city').value='custom';showCustomLocation();
 setPointLocation(null,[],'正在识别选点所在国家和附近城市…');
 $('map-custom-country').textContent='识别中…';
 void searchRegion();
 try{
  const {country,nearby}=await lookupMapPlace(...point);
  if(request!==locationRequest||$('map-city').value!=='custom')return;
  setPointLocation(country,nearby,nearby.length?'城市按选点附近匹配，可点选其他候选。点击地图不会启动采集。':country?'附近没有可识别城市，请改点附近城区或使用上方城市选择。':'未识别到国家或地区，请在陆地城市附近重选。');
  void loadMapJobs();
 }catch(error){
  if(request===locationRequest&&$('map-city').value==='custom')setPointLocation(null,[],'地点暂时无法识别。可重选地图点，或使用上方的常用城市。');
 }
}
citySelect.addEventListener('change',()=>{showLocationDetails();syncMapCollect();showJobResults=false;search();void loadMapJobs();});
let activeCollectionId=null,activeJob=null,jobRows=[],showJobResults=false,collectionSnapshot='',readingMapJobs=false,jobResultRequest=0;
const existingMapTask=place=>place&&knownTasks.find(t=>t.source==='overture'&&mapTaskLocationMatches(t,place));
const mapTaskCity=place=>existingMapTask(place)?.city||place?.name||'';
const collectionScope=()=>({
 city:mapTaskCity(currentMapPlace()),
 center_lat:center[0],center_lng:center[1],radius_km:Number($('map-radius').value),
 keyword:$('map-keyword').value,customer_type:$('map-type').value||'all'
});
const resultJob=()=>inMapJobArea(activeJob,collectionScope())?activeJob:null;
const launching=new Set(),lastLaunch=new Map();
const retryButton=$('map-retry-collection');
async function requestCollectionStart(job){
 if(launching.has(job.id))return;
 if(Date.now()-(lastLaunch.get(job.id)||0)<60000){
  $('map-search-status').textContent='刚请求过启动，请等待一分钟再重试。';return;
 }
 launching.add(job.id);lastLaunch.set(job.id,Date.now());retryButton.disabled=true;
 const status=$('map-search-status');
 status.textContent='采集任务已保存，正在请求即时启动…';
 try{
  const result=await appRequest('/api/lead-enrich',{method:'POST',
    body:JSON.stringify({action:'start-map-job',job_id:job.id})});
  status.textContent=result.notice||'采集任务已保存，等待后台领取。';
 }catch(error){
  status.textContent='即时启动异常：'+error.message+'。任务仍在排队，定时补跑时间不固定。';
 }finally{launching.delete(job.id);retryButton.disabled=false;}
}
retryButton.onclick=async()=>{
 const job=resultJob();
 if(job?.status==='queued'){await requestCollectionStart(job);await loadMapJobs();}
};
const normaliseLead=x=>normalize({...x,id:x.provider_place_id||x.id,dbId:x.id},'database');
function trackCollection(job,{show=false}={}){
 if(activeCollectionId!==job.id){jobRows=[];collectionSnapshot='';}
 activeCollectionId=job.id;activeJob=job;
 if(show){showJobResults=true;page=1;}
}
$('map-job-view').onclick=async()=>{
 if(!resultJob())return;
 showJobResults=!showJobResults;page=1;render();
 if(!showJobResults){await searchCompanies(true);return;}
 void loadMapJobs();
};
const esc=v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
function ensureMap(){
 if(!window.L){$('map-search-status').textContent='地图组件加载失败。请检查网络访问；表格仍可用于筛选。';return null;}
 const m=L.map('lead-map',{zoomControl:true}).setView(center,10);
 L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:18,attribution:'© OpenStreetMap contributors',crossOrigin:true}).addTo(m);
 m.on('click',ev=>void chooseMapPoint(ev.latlng.lat,ev.latlng.lng));
 return m;
}
const map=ensureMap(),markers=map?L.layerGroup().addTo(map):null;
let circle=map?L.circle(center,{radius:radius*1000,color:'#2a82c5',weight:2,fillOpacity:.09}).addTo(map):null;
if(map){
 map.attributionControl.addAttribution('Places: <a href="https://www.geonames.org/" target="_blank" rel="noopener">GeoNames</a> (CC BY 4.0)');
 const target=$('lead-map');
 // Sidebar transition, font layout and browser zoom may change the map size after first paint.
 const refreshSize=()=>{map.invalidateSize({pan:false,animate:false});};
 if(typeof ResizeObserver!=='undefined'){
  const resizeObserver=new ResizeObserver(()=>requestAnimationFrame(refreshSize));
  resizeObserver.observe(target);
 }
 window.addEventListener('resize',refreshSize,{passive:true});
 window.addEventListener('load',()=>{requestAnimationFrame(refreshSize);setTimeout(refreshSize,250);},{once:true});
 map.whenReady(()=>requestAnimationFrame(refreshSize));
 let tileErrors=0;
 map.eachLayer(layer=>{
  if(layer instanceof L.TileLayer){
   layer.on('tileerror',()=>{tileErrors++;
    if(tileErrors>=4)$('map-search-status').textContent='地图底图加载受阻，请检查网络或浏览器扩展；企业筛选仍可使用。';
   });
   layer.on('tileload',()=>{tileErrors=0;});
  }
 });
}

function mapLocate(row){
 activeId=row.id;
 if(map){map.panTo([row.lat,row.lng]);map.setZoom(Math.max(map.getZoom(),11));}
 for(const tr of document.querySelectorAll('#map-results tr'))tr.classList.toggle('active',tr.dataset.id===row.id);
}
function setViewport(){
 if(!map)return;
 if(circle){circle.setLatLng(center);circle.setRadius(radius*1000);}
 map.fitBounds(circle.getBounds(),{padding:[18,18],maxZoom:12});
}
function validWebsite(u){try{const a=new URL(u);return ['https:','http:'].includes(a.protocol)?a.href:null;}catch{return null;}}
function render(){
 radius=Number($('map-radius').value);
 const query=$('map-keyword').value.toLowerCase().trim(),type=$('map-type').value;
 const job=resultJob(),jobView=!!job&&showJobResults;
 const toggle=$('map-job-view');
 toggle.hidden=!job;toggle.textContent=jobView?'查看区域企业':'查看本次新增';toggle.setAttribute('aria-pressed',String(jobView));
 $('map-results-heading').textContent=jobView?'本次新增 · '+job.city+' · '+job.keyword:'区域企业结果';
 const combined=new Map((jobView?jobRows:[...dbRows,...fileRows]).map(r=>[r.id,r]));
 const inRadius=[...combined.values()].map(r=>({...r,km:distance(center[0],center[1],r.lat,r.lng)}))
  .filter(r=>jobView||(r.km<=radius&&(!type||r.type===type)&&matchesIndustryKeyword(r,query)));
 const channel=$('map-contact-filter').value,hideEmpty=$('map-hide-no-contact').checked,sort=$('map-sort').value;
 const counts={total:inRadius.length,email:0,phone:0,both:0,contactable:0};
 for(const r of inRadius){const c=contactChannels(r);if(c.email)counts.email++;if(c.phone)counts.phone++;if(c.email&&c.phone)counts.both++;if(c.email||c.phone)counts.contactable++;}
 $('map-contact-summary').textContent=(jobView?'本次新增 ':'区域内 ')+counts.total+' 家 · 有邮箱 '+counts.email+' 家 · 有电话 '+counts.phone+' 家 · 两者都有 '+counts.both+' 家 · 暂无联系方式 '+(counts.total-counts.contactable)+' 家。无联系方式企业可隐藏，但不会删除。';
 rows=inRadius.filter(r=>(channel==='missing_email'?!contactChannels(r).email:channel==='missing_phone'?!contactChannels(r).phone:contactFilterMatches(r,channel))&&(!hideEmpty||contactPriority(r)>0))
  .sort((a,b)=>sort==='distance'?a.km-b.km:sort==='email'?
    (Number(contactChannels(b).email)-Number(contactChannels(a).email)||contactPriority(b)-contactPriority(a)||a.km-b.km):
    (contactPriority(b)-contactPriority(a)||a.km-b.km));
 const pages=Math.max(1,Math.ceil(rows.length/PAGE_SIZE));page=Math.min(page,pages);
 $('map-count').textContent=jobView?(rows.length+' 家本次新增候选 · 未核实'+(!jobRows.length&&['queued','running'].includes(job.status)?' · 首批入库后自动显示':'')+(jobRows.length>rows.length?' · 当前联系方式筛选隐藏 '+(jobRows.length-rows.length)+' 家':'')):rows.length+' 家区域内企业 · 已有坐标 '+combined.size+' 家 · 新文件预览 '+fileRows.length+' 家。数据不等于已核实客户。';
 $('map-page').textContent=page+' / '+pages;
 $('map-prev').disabled=page<=1;$('map-next').disabled=page>=pages;
 const body=$('map-results');body.replaceChildren();
 if(markers)markers.clearLayers();
 for(const r of rows.slice((page-1)*PAGE_SIZE,page*PAGE_SIZE)){
  const tr=document.createElement('tr');tr.dataset.id=r.id;if(r.id===activeId)tr.classList.add('active');
  const td=document.createElement('td');const check=document.createElement('input');check.type='checkbox';const stored=r.source==='database';check.checked=stored?selectedVerify.has(r.dbId):chosen.has(r.id);check.title=stored?'添加到名单 / 批量核实':'选择导入文件';check.onchange=()=>{const collection=stored?selectedVerify:chosen,key=stored?r.dbId:r.id;if(check.checked)collection.add(key);else collection.delete(key);selectionStatus();tr.classList.toggle('map-selected-row',check.checked);};td.append(check);tr.append(td);if(check.checked)tr.classList.add('map-selected-row');
  for(const value of [r.name,r.category||'待分类',r.km.toFixed(1)+' km']){
   const td=document.createElement('td');td.textContent=value;tr.append(td);
  }
  const site=document.createElement('td');if(validWebsite(r.website)){const a=document.createElement('a');a.href=validWebsite(r.website);a.target='_blank';a.rel='noopener noreferrer';a.textContent='查看官网';site.append(a);}else site.textContent='待查';tr.append(site);
  const contacts=Array.isArray(r.contacts)?r.contacts:[];
  for(const kind of ['email','phone']){
   const td=document.createElement('td');
   const values=contacts.filter(c=>[kind,kind==='email'?'邮箱':'电话'].includes(c.type)).map(c=>String(c.value||'')).filter(Boolean);
   if(values.length){
    for(const value of values.slice(0,2)){const line=document.createElement('div');line.textContent=value;line.title='官网公开来源提取，未验证有效性';td.append(line);}
   }else td.textContent=r.source==='database'?'待核实':'尚未入库';
   tr.append(td);
  }
  const verification=document.createElement('td');verification.textContent=r.enrichmentCategory?(contactOutcomeLabels[r.enrichmentCategory]||r.enrichmentCategory):(r.verificationStatus==='unverified'?'未核实':r.verificationStatus||'未核实');verification.title=r.enrichmentNote||'联系方式尚未完成官网核实';tr.append(verification);
  for(const value of [r.address||'—',r.source==='file'?'新文件 · 待保存':'现有候选']){
   const td=document.createElement('td');td.textContent=value;tr.append(td);
  }
  tr.onclick=e=>{if(e.target.closest('input,a,button'))return;mapLocate(r);};body.append(tr);

 }
 if(markers){for(const r of rows.slice(0,1000)){
   const icon=L.divIcon({className:'',html:'<span class="map-marker '+r.type+'"></span>',iconSize:[19,19],iconAnchor:[9,9]});
   const marker=L.marker([r.lat,r.lng],{icon}).addTo(markers);
   const div=document.createElement('div');div.className='map-popup';const strong=document.createElement('strong');strong.textContent=r.name;div.append(strong);
   const info=document.createElement('small');info.textContent=(r.category||'待分类')+' · '+r.km.toFixed(1)+' km';div.append(info);
   const button=document.createElement('button');button.type='button';button.textContent='在表格中查看';button.onclick=()=>{const index=rows.findIndex(x=>x.id===r.id);page=Math.floor(index/PAGE_SIZE)+1;render();mapLocate(r);document.querySelector('#map-results tr.active')?.scrollIntoView({behavior:'smooth',block:'center'});};div.append(button);
   marker.bindPopup(div);marker.on('click',()=>{activeId=r.id;for(const tr of document.querySelectorAll('#map-results tr'))tr.classList.toggle('active',tr.dataset.id===r.id);});
  }}

 $('map-search-status').textContent=rows.length+' 家命中半径 '+radius+' 公里，当前显示 '+Math.min(PAGE_SIZE,rows.length)+' 家。';
 selectionStatus();
}
function selectionStatus(){
 const count=selectedVerify.size+chosen.size;
 $('map-selected').textContent='已选 '+count+' 家 · 数据库候选 '+selectedVerify.size+' 家 · 待导入文件 '+chosen.size+' 家';
 $('map-save').disabled=!chosen.size;
 $('map-verify').disabled=!selectedVerify.size;
 $('map-save-list').disabled=!selectedVerify.size;$('map-mail-selected').disabled=!selectedVerify.size||chosen.size>0;
}
async function loadSavedLists(){
 const panel=$('map-saved-list-entries');
 const lists=await cloudRequest('lead_saved_lists?select=id,name,lead_ids,city,updated_at&order=updated_at.desc&limit=100');
 panel.replaceChildren();
 if(!lists.length){panel.textContent='尚无已保存名单。先勾选企业，点击「保存已选名单」。';return;}
 for(const list of lists){
  const line=document.createElement('div');line.className='map-saved-row';
  const title=document.createElement('span');title.textContent=list.name+' · '+(list.lead_ids?.length||0)+' 家 · '+(list.city||'多个地区');
  const restore=document.createElement('button');restore.type='button';restore.className='secondary';restore.textContent='恢复选择';
  restore.onclick=()=>{selectedVerify.clear();for(const id of list.lead_ids||[])selectedVerify.add(id);render();$('map-saved-panel').hidden=true;$('map-contact-status').textContent='已恢复「'+list.name+'」名单 '+selectedVerify.size+' 家；跨区域名单需切换城市后查看具体企业。';};
  const remove=document.createElement('button');remove.type='button';remove.className='secondary';remove.textContent='删除';
  remove.onclick=async()=>{if(!confirm('确定删除保存的名单「'+list.name+'」？企业候选本身不会删除。'))return;await cloudRequest('lead_saved_lists?id=eq.'+list.id,{method:'DELETE'});await loadSavedLists();};
  line.append(title,restore,remove);panel.append(line);
 }
}
$('map-save-list').onclick=async()=>{
 const ids=[...selectedVerify];
 if(!ids.length)return;
 const initial=(currentMapPlace()?.name||'多区域')+'-'+new Date().toISOString().slice(0,10);
 const name=prompt('给这 '+ids.length+' 家企业命名并保存到 CRM 名单：',initial);
 if(!name)return;
 const normalized=name.trim();if(normalized.length<2||normalized.length>100){$('map-contact-status').textContent='名单名称需要 2–100 个字符。';return;}
 const button=$('map-save-list');button.disabled=true;
 try{
  await cloudRequest('lead_saved_lists',{method:'POST',body:JSON.stringify({name:normalized,lead_ids:ids,city:currentMapPlace()?.name||'Multiple'})});
  $('map-contact-status').textContent='已保存名单「'+normalized+'」：'+ids.length+' 家。点击「已保存名单」可恢复或删除名单。';
  $('map-saved-panel').hidden=false;await loadSavedLists();
 }catch(e){$('map-contact-status').textContent='保存名单失败：'+e.message;}
 finally{selectionStatus();}
};
$('map-show-lists').onclick=async()=>{$('map-saved-panel').hidden=false;try{await loadSavedLists();}catch(e){$('map-saved-list-entries').textContent='读取名单失败：'+e.message;}};
$('map-saved-close').onclick=()=>{$('map-saved-panel').hidden=true;};

function search(){radius=Number($('map-radius').value);setViewport();page=1;render();}
async function searchCompanies(force=false){
 const status=$('map-search-status');
 search();
 try{
  if(!await loadRegion(force===true))return;
  search();
  status.textContent=rows.length
   ? '找到 '+rows.length+' 家已采集企业，可直接勾选。点击「采集外部企业」可查找新线索。'
   : '当前条件下暂无结果。可调整筛选，或点击「采集外部企业」查找新线索。';
 }catch(error){status.textContent='读取区域企业失败：'+error.message+'。请重试。';}
}
function searchRegion(force=false){showJobResults=false;return searchCompanies(force===true);}
$('map-search-button').onclick=searchRegion;
// Automatically hand completed regional searches to the existing durable website queue.
// The browser only submits the initial bounded batch; Vercel processes it in the background.
const AUTO_ENRICH_MAX=25;
const autoEnrichSeen=new Set();
async function autoEnrichCompletedJob(job){
 if(!job||job.status!=='completed'||!job.inserted)return;
 const storageKey='map-auto-enrich-v1:'+job.id;
 if(autoEnrichSeen.has(job.id)||localStorage.getItem(storageKey))return;
 autoEnrichSeen.add(job.id);
 try{
  const leadRows=await cloudRequest(mapJobLeadQuery(job,'id,contacts,website,review_status,crm_company_id,enrichment_checked_at,enrichment_result_category')
   +'&website=ilike.https%3A%2F%2F%25');
  const lacking=leadRows.filter(x=>x.review_status==='pending'&&!x.enrichment_checked_at&&!x.enrichment_result_category&&x.website?.startsWith('https://')&&
    (!contactChannels(x).email||!contactChannels(x).phone))
    .sort((a,b)=>contactPriority(a)-contactPriority(b)).slice(0,AUTO_ENRICH_MAX);
  if(!lacking.length){localStorage.setItem(storageKey,'nothing-to-fill');return;}
  const response=await appRequest('/api/lead-batch',{method:'POST',
   body:JSON.stringify({ids:lacking.map(x=>x.id)})});
  if(response.error&&!(response.queued>0))throw Error(response.error);
  localStorage.setItem(storageKey,String(response.queued||0));
  const note=$('map-contact-status');
  if(note)note.textContent='采集完成，自动提交 '+(response.queued||0)+' 家缺失邮箱/电话企业至后台官网补全队列。不会自动发送邮件，结果仍标记来源与质量状态。';
 }catch(e){
  autoEnrichSeen.delete(job.id);
  const note=$('map-contact-status');
  if(note)note.textContent='自动补全派发未成功：'+e.message+'。可使用「一键补全联系方式」重试。';
 }
}
function collectionStatus(message){
 const node=$('map-collection-progress');
 node.hidden=!message;
 if(node.textContent!==message)node.textContent=message;
 retryButton.hidden=!message||resultJob()?.status!=='queued';
}
async function updateCollectionProgress(job){
 const changed=activeJob?.id!==job.id||activeJob?.status!==job.status;
 trackCollection(job);collectionStatus(jobProgressText(job));
 const snapshot=jobResultSnapshot(job);
 if(!job.inserted||snapshot===collectionSnapshot){if(changed)render();return;}
 const request=++jobResultRequest;
 try{
  const added=await cloudRequest(mapJobLeadQuery(job));
  if(resultJob()?.id!==job.id||request!==jobResultRequest)return;
  jobRows=added.map(normaliseLead).filter(Boolean);
  collectionSnapshot=snapshot;
  render();
 }catch{if(resultJob()?.id===job.id)collectionStatus(jobProgressText(job)+' · 本次结果读取失败，自动重试');}
}
async function loadMapJobs(){
 const list=$('map-job-list');if(!list||readingMapJobs)return;
 readingMapJobs=true;
 try{
  const scope=collectionScope(),cityName=scope.city;
  const cityQuery=cityName?'&city=eq.'+encodeURIComponent(cityName):'';
  const jobs=await cloudRequest('lead_map_search_jobs?select=id,task_id,city,center_lat,center_lng,radius_km,keyword,customer_type,status,processed,inserted,located_existing,skipped,error_message,created_at&order=created_at.desc&limit=12'+cityQuery);
  if(!cityName){collectionStatus('');return;}
  if(!inMapJobArea(scope,collectionScope()))return;
  let tracked=jobs.find(j=>j.id===activeCollectionId&&inMapJobArea(j,scope));
  if(!tracked&&resultJob()&&activeCollectionId){
   const exact=await cloudRequest('lead_map_search_jobs?select=id,task_id,city,center_lat,center_lng,radius_km,keyword,customer_type,status,processed,inserted,located_existing,skipped,error_message,created_at&id=eq.'+activeCollectionId+'&limit=1');
   tracked=exact.find(j=>inMapJobArea(j,collectionScope()));
  }
  const nearby=jobs.find(j=>mapJobMatches(j,collectionScope()))||jobs.find(j=>inMapJobArea(j,collectionScope()));

  list.replaceChildren();
  if(!jobs.length){list.textContent='尚无后台采集任务。选择城市、半径和关键词后，可点击「采集外部企业」。';collectionStatus('');return;}
  const statuses={queued:'等待后台执行',running:'正在采集',completed:'采集完成',failed:'失败'};
  for(const j of jobs){
   const row=document.createElement('div');row.className='map-job-row';
   const details=document.createElement('span');details.textContent=j.city+' · '+j.radius_km+'km · '+j.keyword+' · '+(statuses[j.status]||j.status);
   const stats=document.createElement('small');
   stats.textContent='扫描入库处理 '+j.processed+' 条 · 新增 '+j.inserted+' · 补坐标 '+j.located_existing+(j.error_message?' · 原因：'+j.error_message:'');
   row.append(details,stats);
   if(inMapJobArea(j,collectionScope())){
    const resultButton=document.createElement('button');resultButton.type='button';resultButton.className='secondary';resultButton.textContent='查看本次新增';
    resultButton.onclick=()=>{trackCollection(j,{show:true});render();void updateCollectionProgress(j);};
    row.append(resultButton);
   }
   list.append(row);
   if(j.status==='completed'&&j.id===(tracked||nearby)?.id)void autoEnrichCompletedJob(j);
  }
  const current=tracked||nearby;
  if(current)await updateCollectionProgress(current);else collectionStatus('');
 }catch(e){list.textContent='读取采集任务失败：'+e.message;}
 finally{readingMapJobs=false;}
}
$('map-refresh-jobs').onclick=async()=>{await loadMapJobs();await loadDb();};
const normalizeSearchTerm=term=>term.trim().toLowerCase();
async function submitRegionCollection(){
 if($('map-collect').disabled)return false;
 const status=$('map-search-status');
 const km=Number($('map-radius').value),term=normalizeSearchTerm($('map-keyword').value);
 const city=currentMapPlace();
 const [lat,lng]=center,type=$('map-type').value||'all';
 if(!city?.name||!city.country){
  status.textContent='请从地图定位国家和附近城市后再采集。';return false;
 }
 if(km>50){status.textContent='100 公里自动采集尚未开放，请先选择 10、25 或 50 公里。';return false;}
 if(term.length<2||term.length>80){status.textContent='请输入 2–80 字的行业关键词，例如 logistics、import、wholesale。';return false;}
 collectionSubmitting=true;syncMapCollect();
 try{
  // Reuse a same-city Overture task when one exists; create it when exploring a new city.
  let task=existingMapTask(city);
  if(!task){
   const created=await cloudRequest('lead_discovery_tasks',{method:'POST',
    headers:{Prefer:'return=representation'},body:JSON.stringify({
    country:city.country,city:city.name,source:'overture',keywords:[term],target_count:500,status:'pending'})});
   task=Array.isArray(created)?created[0]:created;
   if(!task?.id)throw Error('城市任务创建失败');
   knownTasks.push(task);
  }
  const jobCity=task.city||city.name;
  const recent=await cloudRequest('lead_map_search_jobs?select=id,task_id,status,city,center_lat,center_lng,radius_km,keyword,customer_type,created_at,processed,inserted,located_existing,skipped&city=eq.'+encodeURIComponent(jobCity)+'&status=in.(queued,running)&radius_km=eq.'+km+'&keyword=eq.'+encodeURIComponent(term)+'&customer_type=eq.'+encodeURIComponent(type)+'&order=created_at.asc&limit=50');
  const duplicate=recent.find(j=>mapJobMatches(j,{city:jobCity,center_lat:lat,center_lng:lng,radius_km:km,keyword:term,customer_type:type}));
  let job=duplicate;
  if(!duplicate){
   const created=await cloudRequest('lead_map_search_jobs',{method:'POST',
     headers:{Prefer:'return=representation'},body:JSON.stringify({
     task_id:task.id,city:jobCity,center_lat:lat,center_lng:lng,
     radius_km:km,keyword:term,customer_type:type,status:'queued'})});
   job=Array.isArray(created)?created[0]:created;
   if(!job?.id)throw Error('任务保存成功状态未知，请刷新采集任务后重试');
  }
  trackCollection(job,{show:true});
  collectionStatus(jobProgressText(job));render();
  void loadMapJobs();
  if(duplicate?.status==='running'){
   status.textContent='同条件采集已经运行中，下方会自动显示本次新增。';
  }else{
   await requestCollectionStart(job);
  }
  await loadMapJobs();return true;
 }catch(e){status.textContent='提交采集失败：'+e.message;return false;}
 finally{collectionSubmitting=false;syncMapCollect();}
}
$('map-collect').onclick=()=>navigator.locks?.request
 ? navigator.locks.request('map-lead-submit',{ifAvailable:true},lock=>lock?submitRegionCollection():false)
 : submitRegionCollection();

$('map-contact-filter').onchange=search;
$('map-hide-no-contact').onchange=search;
$('map-sort').onchange=search;
$('map-radius').onchange=searchRegion;
$('map-type').onchange=()=>{showJobResults=false;search();};
$('map-keyword').addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.isComposing){clearTimeout(keywordTimer);void searchRegion();}});
let keywordTimer;
$('map-keyword').addEventListener('input',()=>{clearTimeout(keywordTimer);keywordTimer=setTimeout(searchRegion,250);});
function showCustomLocation(){
 const custom=$('map-city').value==='custom';
 for(const id of ['map-custom-country-label','map-custom-city-label','map-location-status'])$(id).hidden=!custom;
}
$('map-city').onchange=()=>{++locationRequest;showCustomLocation();const val=$('map-city').value;setPointLocation(null,[],'请在地图上选点，自动带入国家和附近城市。');if(CITIES[val]){center=CITIES[val].center.slice();void searchRegion();}else $('map-custom-country').textContent='请在地图上选点';};
$('map-reset').onclick=()=>{showJobResults=false;activeCollectionId=null;activeJob=null;jobRows=[];collectionSnapshot='';++jobResultRequest;collectionStatus('');$('map-city').value='hamburg';++locationRequest;showCustomLocation();setPointLocation(null);center=CITIES.hamburg.center.slice();$('map-radius').value='50';$('map-type').value='';$('map-keyword').value='';$('map-contact-filter').value='any';$('map-hide-no-contact').checked=false;$('map-sort').value='contact';void searchCompanies();};
$('map-prev').onclick=()=>{page=Math.max(1,page-1);render();};
$('map-next').onclick=()=>{page++;render();};
$('map-select-all').onclick=()=>{for(const r of rows.slice((page-1)*PAGE_SIZE,page*PAGE_SIZE))if(r.source==='file')chosen.add(r.id);else if(r.dbId)selectedVerify.add(r.dbId);render();};
$('map-clear').onclick=()=>{chosen.clear();selectedVerify.clear();render();};
$('map-select-filtered').onclick=()=>{for(const r of rows){if(r.source==='file')chosen.add(r.id);else if(r.dbId)selectedVerify.add(r.dbId);}render();};
$('map-file').onchange=async()=>{
 const f=$('map-file').files?.[0];if(!f)return;
 try{const parsed=parseGeoText(await f.text(),f.name);fileRows=parsed.rows;chosen.clear();$('map-save-status').textContent='文件 '+parsed.original+' 条，'+parsed.rows.length+' 条包含有效坐标；'+parsed.missing+' 条缺失地点坐标或格式无效。请核对来源、区域与许可证。';search();}
 catch(e){$('map-save-status').textContent='读取文件失败：'+e.message;}
};
// One clear primary action: reuse outstanding research jobs first; otherwise
// enqueue a small batch from the current map-filtered region.
$('map-auto-contact').onclick=async()=>{
 const button=$('map-auto-contact'),notice=$('map-contact-status');
 if(button.disabled)return;
 button.disabled=true;
 try{
  const city=CITIES[$('map-city').value]?.name||null;
  if(!city){notice.textContent='请先选择支持的城市，再领取首次补全任务。';return;}
  notice.textContent='正在领取 '+city+' 从未补全的企业，并交给后台执行…';
  const result=await appRequest('/api/lead-batch',{method:'POST',
   body:JSON.stringify({action:'enqueue_priority',limit:30,city})});
  notice.textContent=(result.message||result.error||'任务已提交')+
   ' · 入队 '+(result.queued||0)+' 家 · 已派发 '+(result.published||0)+' 家。'+
   '后台独立运行；成功、无新增、网站失败分别记录，不会自动发送邮件。';
 }catch(error){notice.textContent='后台补全提交失败：'+error.message;}
 finally{button.disabled=false;}
};
$('map-dispatch-queued').onclick=async()=>{if(contactProgress.active)return;
 const btn=$('map-dispatch-queued'),notice=$('map-contact-status');btn.disabled=true;
 try{
  const jobs=await cloudRequest('lead_enrich_jobs?select=id,lead_id&status=eq.queued&order=created_at.asc&limit=6');
  if(!jobs.length){notice.textContent='当前没有排队中的官网核实任务。';return;}
  notice.textContent='开始逐家访问官网，本次最多处理 '+jobs.length+' 家，请保持页面打开…';
  await loadProgressNames(jobs);contactProgress.start(jobs.length,'地图企业联系方式补全');let completed=0,added=0,failed=0;
  for(let i=0;i<jobs.length;i+=2){
   const batch=jobs.slice(i,i+2);mapProgressBatch(batch);
   const result=await appRequest('/api/lead-enrich',{method:'POST',body:JSON.stringify({action:'drain',ids:batch.map(j=>j.id)})});
   mapProgressResult(result);completed+=result.completed||0;added+=result.added||0;
   failed+=(result.results||[]).filter(x=>x.status==='failed').length;
   notice.textContent='已处理 '+Math.min(i+2,jobs.length)+' / '+jobs.length+' 家：完成 '+completed+'，新增公开联系方式 '+added+'，失败 '+failed+'。';
  }
  notice.textContent+=' 本批已结束；未完成的任务可再次点击。联系方式仍需人工核实。';
  await loadDb();
 }catch(e){contactProgress.interrupt(e.message);notice.textContent='执行中断：'+e.message+'。已经完成的记录会保留，可再次处理剩余任务。';}
 finally{if(contactProgress.active)contactProgress.complete();btn.disabled=false;}
};

$('map-verify').onclick=async()=>{
 const selected=[...selectedVerify];
 const eligible=dbRows.filter(r=>selectedVerify.has(r.dbId)&&r.website.startsWith('https://'));
 const notice=$('map-contact-status');
 if(!eligible.length){notice.textContent='当前选中的企业没有 HTTPS 官网。请先核实 HTTP 网站能否安全升级到 HTTPS，或补充企业官网。';return;}
 if(!confirm('为 '+eligible.length+' 家 HTTPS 官网企业建立公开联系方式核实任务？提取结果不是邮箱有效性验证，也不会发送邮件。'))return;
 const btn=$('map-verify');btn.disabled=true;
 try{
  let queued=0,published=0;
  for(let i=0;i<eligible.length;i+=100){
   const response=await appRequest('/api/lead-batch',{method:'POST',body:JSON.stringify({ids:eligible.slice(i,i+100).map(r=>r.dbId)})});
   queued+=response.queued||0;published+=response.published||0;
   if(response.error)notice.textContent='部分任务派发失败：'+response.error;
  }
  notice.textContent='已选择 '+selected.length+' 家，符合 HTTPS 条件 '+eligible.length+' 家；新增核实任务 '+queued+'，已派发 '+published+'。请在线索的官网补全队列检查结果。';
  selectedVerify.clear();await loadDb();
 }catch(e){notice.textContent='官网核实启动失败：'+e.message;}
 finally{selectionStatus();}
};
let regionKey='', regionRequest;
async function loadRegion(force=false,quiet=false){
 const [lat,lng]=center,km=Number($('map-radius').value),key=[lat,lng,km].join(',');
 if(!force&&regionRequest?.key===key)return regionRequest.promise;
 if(!force&&regionKey===key&&!regionRequest)return true;
 if(regionKey!==key){dbRows=[];regionKey='';render();}
 if(!quiet)$('map-search-status').textContent='正在读取区域企业…';
 const request={key};
 regionRequest=request;
 request.promise=(async()=>{
  const latSpan=km/110, lngSpan=latSpan/Math.max(0.00001,Math.cos((Math.abs(lat)+latSpan)*Math.PI/180));
  const west=lng-lngSpan,east=lng+lngSpan;
  const longitude=lngSpan>=180||Math.abs(lat)+latSpan>=90?'':west<-180?'&or=(map_lng.gte.'+(west+360)+',map_lng.lte.'+east+')':
   east>180?'&or=(map_lng.gte.'+west+',map_lng.lte.'+(east-360)+')':
   '&map_lng=gte.'+west+'&map_lng=lte.'+east;
  const query='lead_discovery_leads?select='+MAP_LEAD_FIELDS
   +'&map_lat=gte.'+(lat-latSpan)+'&map_lat=lte.'+(lat+latSpan)+longitude+'&review_status=neq.rejected&order=id.asc&limit=500';
  const leads=[];
  try{
   for(let offset=0;;offset+=500){
    const batch=await cloudRequest(query+'&offset='+offset);
    if(regionRequest!==request)return false;
    leads.push(...batch);
    if(batch.length<500)break;
   }
   dbRows=leads.map(normaliseLead).filter(Boolean);
   regionKey=key;
   return true;
  }catch(error){if(regionRequest!==request)return false;throw error;}
  finally{if(regionRequest===request)regionRequest=null;}
 })();
 return request.promise;
}
async function loadDb(){
 try{
  const [,tasks]=await Promise.all([
   loadRegion(true),
   cloudRequest('lead_discovery_tasks?select=id,country,city,source&source=eq.overture&order=created_at.desc&limit=100')]);
  const sel=$('map-task');sel.replaceChildren(new Option('请选择对应城市的 Overture 任务',''));for(const t of tasks)sel.append(new Option(t.country+' / '+t.city+' · '+t.id.slice(0,8),t.id));
  knownTasks=tasks;const active=currentMapPlace();const match=active&&tasks.find(t=>mapTaskLocationMatches(t,active));if(match)sel.value=match.id;
  await searchCompanies();
  await loadMapJobs();
  if(!dbRows.length)$('map-save-status').textContent='现有候选记录暂无地理坐标。请上传新版 Overture 地区文件生成点位并保存，之后地图会自动从数据库读取。';
 }catch(e){$('map-count').textContent='读取数据失败：'+e.message+'。请从客户资源页面登录。';}
}
$('map-save').onclick=async()=>{
 if(!currentUser()){$('map-save-status').textContent='请先登录后再入库';return;}
 const task=$('map-task').value,release=$('map-release').value.trim();
 if(!task){$('map-save-status').textContent='请先选对应城市的 Overture 任务';return;}
 if(!/^20\d{2}-\d{2}-\d{2}(\.\d+)?$/.test(release)){$('map-save-status').textContent='请输入数据发布版本，如2026-09-23.1';return;}
 const selected=fileRows.filter(x=>chosen.has(x.id));
 if(!selected.length)return;
 if(!confirm('确定将 '+selected.length+' 家带位置的企业存入待核实候选池吗？请确保文件来源地区与任务一致。'))return;
 const button=$('map-save');button.disabled=true;let inserted=0,located=0,skipped=0;
 try{
  for(let i=0;i<selected.length;i+=50){
   const result=await cloudRequest('rpc/lead_map_stage',{method:'POST',body:JSON.stringify({p_task_id:task,p_release:release,p_rows:selected.slice(i,i+50)})});
   inserted+=result.inserted||0;located+=result.located_existing||0;skipped+=result.skipped||0;
   $('map-save-status').textContent='保存中 '+Math.min(i+50,selected.length)+' / '+selected.length+'…';
  }
  $('map-save-status').textContent='完成：新增 '+inserted+' 家，补全已有位置 '+located+' 家，重复跳过 '+skipped+' 家。所有记录保持待核实，不发送邮件。';
  chosen.clear();fileRows=[];$('map-file').value='';await loadDb();
 }catch(e){$('map-save-status').textContent='入库失败：'+e.message;}finally{selectionStatus();}
};
loadDb();
// Poll while the operator is on the map page. Once a region finishes,
// enqueue the limited website-completion batch without another click.
setInterval(()=>{if(!document.hidden&&currentUser())void loadMapJobs();},5000);
$('map-mail-selected').onclick=()=>openAcquisitionMail('lead',[...selectedVerify].map(id=>({id})),$('map-mail-selected')).catch(e=>{$('map-contact-status').textContent=e.message;});
