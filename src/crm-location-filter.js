import {CRM_REGIONS,crmRegionLabel,mountCrmRegionOptions} from './crm-region-options.js';

const commonCountries=['DE','PL','CN','NL','BE','CZ','HU','IT','FR','GB','RU','KZ','IR','US'];
const cityNames={
 DE:['汉堡','杜伊斯堡','柏林','法兰克福'],PL:['华沙','马拉舍维奇','格但斯克','罗兹'],
 CN:['上海','宁波','深圳','武汉','西安','郑州','重庆','成都','义乌'],
 NL:['鹿特丹'],BE:['安特卫普'],CZ:['布拉格'],HU:['布达佩斯'],IT:['米兰'],FR:['巴黎'],GB:['伦敦'],
 RU:['莫斯科'],KZ:['阿拉木图'],IR:['德黑兰']
};
export function crmLocationFilters(country,city){
 return country?{region_country:country,...(city.trim()?{region_city:city.trim()}:{} )}:{};
}

export function installCrmLocationFilter({country,city,list,catalog,loadCities}){
 const cache=new Map(); let version=0;
 const label=(r)=>r.name_zh+' / '+r.name_en;
 function updateCountries(){
  const current=country.value;
  const choices=catalog.filter(r=>r.enabled).sort((a,b)=>{
   const pos=k=>commonCountries.indexOf(k)<0?999:commonCountries.indexOf(k);
   return pos(a.iso2)-pos(b.iso2)||a.name_zh.localeCompare(b.name_zh,'zh-CN');
  });
  country.replaceChildren(new Option('全部国家 / 地区',''),...choices.map(r=>new Option(label(r),r.iso2)));
  if(choices.some(r=>r.iso2===current))country.value=current;
  else clear();
 }
 function paint(iso,items=[]){
  const common=(cityNames[iso]||[]).flatMap(name=>CRM_REGIONS.filter(r=>r[0]===name));
  const seen=new Set(common.flatMap(r=>[...r,crmRegionLabel(r)].map(s=>s.toLowerCase())));
  const extra=[];
  for(const item of items){if(typeof item!=='string')continue;const name=item.trim(),key=name.toLowerCase();if(name&&!seen.has(key)){seen.add(key);extra.push([name]);}}
  mountCrmRegionOptions(list,[...common,...extra]);
 }
 function clear(){version++;city.value='';city.disabled=true;city.placeholder='先选国家 / 地区';paint('');}
 async function changeCountry(){
  const iso=country.value,id=++version;
  city.value='';city.disabled=!iso;city.placeholder=iso?'全部城市，可输入中英文':'先选国家 / 地区';
  paint(iso,cache.get(iso));
  if(!iso||cache.has(iso))return;
  try{const items=await loadCities(iso);if(!Array.isArray(items))return;cache.set(iso,items);if(id===version&&country.value===iso)paint(iso,items);}catch{ /* Common and free-text options remain available. */ }
 }
 country.addEventListener('change',changeCountry);
 updateCountries();
 return {clear,updateCountries};
}
