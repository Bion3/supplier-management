import {dateValue,destination,excludeFutureActuals} from './tracking-model.js';
export const HANOU='汉欧';
export const WUHAN='武汉吴家山';
const str=x=>String(x??'').trim();
const stops={'马拉':'Malaszewicze','马拉舍维奇':'Malaszewicze','杜伊斯堡':'Duisburg','汉堡':'Hamburg','米兰':'Milan','贝尔格莱德':'Belgrade','多瑙斯克雷达':'Dunajska Streda','布达佩斯':'Budapest'};
const at=(v)=>dateValue(v);
const stationName=v=>stops[str(v)]||destination(v);
export function isHanouWorkbook(sheets){
 return sheets.some(s=>s.name==='班列运踪'&&s.rows[0]?.includes('班列编号'))&&sheets.some(s=>s.name==='班列详情'&&s.rows[0]?.includes('实际抵达时间'));
}
export function parseHanouWorkbook(sheets,{filename,asOf,confirmLabel=false}){
 if(!isHanouWorkbook(sheets))throw Error('汉欧报表需同时包含「班列运踪」和「班列详情」');
 const read=(name)=>{const [headers=[],...rows]=sheets.find(s=>s.name===name)?.rows||[];return rows.map((r,i)=>({row:i+2,get:key=>r[headers.indexOf(key)]}));};
 const reports=read('班列运踪').filter(r=>str(r.get('班列编号'))),boxRows=read('班列详情'),abnormal=read('异常信息');
 const keys=[...new Set(reports.map(r=>str(r.get('班列编号'))))];
 if(keys.length!==1||!/^WB-20\d{2}-\d{4}-[A-Z0-9]+$/i.test(keys[0])||reports.some(r=>!['吴家山','武汉吴家山'].includes(str(r.get('始发站')))))throw Error('未识别到同一班次的武汉吴家山起运记录');
 const key=keys[0],m=key.match(/^WB-(\d{4})-(\d{2})(\d{2})-/i),planned=dateValue(`${m[1]}-${m[2]}-${m[3]}`);
 if(!planned)throw Error('班次编号日期无效');
 const events=reports.map(r=>{const raw=str(r.get('到站距离(km)'));return {at:at(r.get('追踪时间')),location:str(r.get('当前位置')),km:raw&&Number.isFinite(Number(raw))?Number(raw):null,remark:str(r.get('备注')),row:r.row};}).filter(x=>x.at&&x.location);
 const sourceDays=[...events.map(x=>x.at),...boxRows.map(x=>at(x.get('追踪时间'))),...abnormal.map(x=>at(x.get('发生时间')))].filter(Boolean).sort();
 const lastSourceDay=sourceDays.at(-1)?.slice(0,10);
 if(!lastSourceDay)throw Error('未找到源文件的追踪时间');
 if(asOf&&asOf<lastSourceDay)throw Error('报表截至日期早于原表最新追踪日期');
 const cutoff=lastSourceDay, warns=[],boxMap=new Map();
 for(const r of boxRows){
  const number=str(r.get('箱号')).replace(/\s/g,'').toUpperCase();
  if(!/^[A-Z]{4}\d{7}$/.test(number))continue;
  const trace={row:r.row,at:at(r.get('追踪时间')),dest:stationName(r.get('上下货站')),location:str(r.get('当前位置')),
   status:str(r.get('状态')),remark:str(r.get('备注')),size:str(r.get('箱型')),eta:at(r.get('预计抵达时间')),
   actual:at(r.get('实际抵达时间')),wagon:str(r.get('境外车板号'))};
  if(!boxMap.has(number))boxMap.set(number,[]);
  boxMap.get(number).push(trace);
 }
 const containers=[...boxMap].map(([number,trace])=>{
  trace.sort((a,b)=>(b.at||'').localeCompare(a.at||'')||a.row-b.row);
  const last=trace[0],same=trace.filter(x=>x.dest===last.dest);
  const valid=same.filter(x=>x.actual&&x.actual.slice(0,10)<=cutoff&&x.actual>=planned);
  const dates=[...new Set(valid.map(x=>x.actual))];
  if(dates.length>1)warns.push({label:'同箱终到日期有冲突（未计实到）',row:last.row,value:dates.join(' / ')});
  const arrival=dates.length===1?dates[0]:null;
  return {number,dest:last.dest,size:last.size,arrival,arrivalPrecision:arrival?'day':null,eta:last.eta,mala:last.dest==='Malaszewicze'?arrival:null,
   euDeparture:null,terminal:'',part:'',row:last.row,remark:last.remark,reportedStatus:last.status,lastLocation:last.location,trace};
 });
 if(!containers.length)throw Error('班列报表没有识别到有效箱号');
 const issues=new Map();
 for(const r of abnormal){
  const container=str(r.get('箱号')).toUpperCase(),msg=str(r.get('异常内容')),when=at(r.get('发生时间'));
  if(!container||!msg||!when)continue;
  const id=container;
  if(!issues.has(id))issues.set(id,{train:key,key,container,operator:HANOU,filename,asOf:cutoff,dest:containers.find(c=>c.number===container)?.dest||'未注明',
   problem:'汉欧异常记录',events:[],open:true,closureKnown:false,finished:''});
  issues.get(id).events.push({at:when,text:msg,row:r.row});
 }
 for(const i of issues.values())i.events.sort((a,b)=>a.at.localeCompare(b.at)||a.row-b.row);
 const detail=excludeFutureActuals({key,name:key,operator:HANOU,origin:WUHAN,filename,asOf:cutoff,planned,plannedConfirmed:confirmLabel,departure:null,
  departureBasis:confirmLabel?'汉欧班次编号日期（用户确认，日级估算）':'汉欧班次编号日期（发运日未核实）',
  borderArrival:null,borderDeparture:null,brestArrival:null,brestDeparture:null,events,containers,latest:{},trainDestination:stationName(reports[0].get('终点站'))});
 if(warns.length)detail.dateWarnings=[...(detail.dateWarnings||[]),...warns];
 return {trains:[detail],incidents:[...issues.values()],domestic:[],warnings:warns,sourceDay:cutoff};
}
