import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';
import {offsetMonth,monthlyTracking,monthlyStageComparison} from "../src/tracking-month-model.js";
import {latestReportedPoint,unfinishedProgress} from "../src/tracking-model.js";
import {parseHanouWorkbook} from '../src/tracking-hanou.js';
import {planningGroups,summarizePlan,comparePlanStages,malaPlanDays,trackingDateWindows} from '../src/tracking-plan-model.js';
import {trackingChartData} from '../src/tracking-charts.js';
import {excludeFutureActuals,destinationArrival} from '../src/tracking-model.js';
import {dateValue,parseSheets,stage,summarize,stats,days,attachDomestic,workbookSheets,trainKey,departureInfo,fromXianDays} from '../src/tracking-model.js';
test('reject incomplete and invalid dates; retain serial Excel clock values',()=>{assert.equal(dateValue('2026/10/'),null);assert.equal(dateValue('2026/02/30'),null);assert.equal(dateValue('2026/10/09 03:50'),'2026-10-09T03:50:00');assert.equal(dateValue(46300),'2026-10-05T00:00:00');assert.equal(days('2026-10-10T00:00:00','2026-10-09T00:00:00'),null);});
const fixture=()=>[{name:'WB1009-605 FTS',rows:[[],[null,'Update time','Current Location','kms to Brest','Latest ATA KZH border','Latest ATD KZH border','Remark',null,null,null,null,null,null,'Latest ATA Duis'],[null,'2026/10/20','Orsk',2921,'2026/10/11 12:00','2026/10/18 12:00','ATD XIAN 2026/10/09 03:50',null,null,null,null,null,null,'2026/10/25 10:00'],[null,null,'Tobol',3500,null,null,'part 2-1 unit'],[null,null,null,null,'Latest ATA Brest'],[null,null,null,null,'2026/10/24 01:00'],[null,'No.','Container','Part','remark','Size','Destination','ATA Mala','ETD  Mala','ATD Mala','ETA DEST','ATA DEST','Pick-up notice /ATB/MRN','Destination terminal'],[null,1,'XAGU1234567','part 1',null,'40HQ','dui','2026/10/23',null,'2026/10/24','2026/10/25','2026/10/25',null,'DIT'],[null,2,'XAGU1234568','part 2','detached','40HQ','dui',null,null,null,'2026/10/27',null,null,'DIT']]}];
test('never apply overview ATA to detached containers or ETA to actuals',()=>{const t=parseSheets(fixture(),{operator:'DB',asOf:'2026-10-30'}).trains[0],s=summarize(t);assert.equal(s.total,2);assert.equal(s.arrived,1);assert.equal(s.dests[0].totalDays,null);assert.equal(s.borderDays,7);assert.equal(t.events.length,2);assert.equal(stage(t.containers[1],t),'布列斯特');assert.equal(t.containers[1].arrival,null);});
test('Brest must not become the border-arrival when border cells are missing',()=>{const f=fixture();f[0].rows[2][4]=null;f[0].rows[2][5]=null;const t=parseSheets(f,{operator:'DB'}).trains[0];assert.equal(t.borderArrival,null);assert.equal(t.borderDeparture,null);assert.equal(t.brestArrival,'2026-10-24T01:00:00');});
test('continuation rows keep case identity, progress and explicit finished flag',()=>{const r=parseSheets([{name:'Sheet1',rows:[['Train','Cntr No.','Dest','Problem','Update Time','Status','Finished'],['WBE26100403','A/B','mala','wagon damage','2026/10/19','damaged','No'],[null,null,null,null,'2026/10/23','Repair finished',null]]}],{operator:'RTSB'}).incidents;assert.equal(r.length,1);assert.equal(r[0].events.length,2);assert.equal(r[0].open,true);assert.equal(r[0].dest,'Malaszewicze');});
test('ambiguous domestic match must not fill actual departure',()=>{const t={key:'WB1009-1',operator:'DB',asOf:'2026-10-30'},d={name:'WB1009-DB-1',operator:'DB',departure:'2026-10-09T03:50:00',events:[]};attachDomestic([t],[d,{...d,name:'WB1009-DB-2'}]);assert.equal(t.departure,undefined);attachDomestic([t],[d]);assert.equal(t.departure,d.departure);});
test('P90 and medians retain correct sample counts',()=>{assert.deepEqual(stats([1,2,3,4,null]),{n:4,mean:2.5,median:2.5,p90:4});});
test('confirmed label date supplies day precision without fabricating an actual ATD',()=>{const f=fixture();f[0].name='121616 WBE26100403';f[0].rows[2][6]=null;f[0].rows[8][11]='2026/10/26 23:30';const t=parseSheets(f,{operator:'RTSB',asOf:'2026-10-30'}).trains[0],s=summarize(t);assert.equal(t.departure,null);assert.equal(departureInfo(t).value,'2026-10-04');assert.equal(s.origin,'西安');assert.equal(s.dispatchPrecision,'day');assert.equal(s.dests[0].totalDays,22);assert.equal(s.dests[0].dateBased,true);assert.equal(fromXianDays(t,'2026-11-05T00:00:00'),null);});
test('actual departure overrides label date for elapsed time',()=>{const t={departure:'2026-10-05T12:00:00',planned:'2026-10-04T00:00:00',asOf:'2026-10-30'};assert.equal(fromXianDays(t,'2026-10-07T00:00:00'),1.5);assert.equal(departureInfo(t).precision,'time');});
test('same-day operator services remain distinct and do not share a guessed domestic ATD',()=>{const a={key:trainKey('112999 XIAN-2551 WB0101'),operator:'RTSB',asOf:'2026-10-30'},b={...a,key:trainKey('113000 XIAN-2552 WB0101')};assert.notEqual(a.key,b.key);attachDomestic([a,b],[{name:'WB0101-RTSB-1',operator:'RTSB',departure:'2026-01-01T03:50:00'}]);assert.equal(a.departure,undefined);assert.equal(b.departure,undefined);});
test('Excel used ranges beginning in B preserve physical column positions',()=>{const context={};vm.createContext(context);vm.runInContext(fs.readFileSync(new URL('../src/vendor/xlsx.full.min.js',import.meta.url),'utf8'),context);const XLSX=context.XLSX,s=fixture()[0],ws=XLSX.utils.aoa_to_sheet(s.rows);ws['!ref']='B1:N9';const sheets=workbookSheets({SheetNames:[s.name],Sheets:{[s.name]:ws}},XLSX);const t=parseSheets(sheets,{operator:'DB'}).trains[0];assert.equal(t.departure,'2026-10-09T03:50:00');assert.equal(t.borderArrival,'2026-10-11T12:00:00');assert.equal(t.events.length,2);});

test('report cutoff excludes future actual nodes, retains source warning and future ETA',()=>{
 const t={asOf:'2026-12-09',latest:{'Latest ATA Mala':'2026-12-10T00:00:00'},containers:[{row:19,mala:'2027-10-27T00:00:00',arrival:'2026-12-09T09:00:00',eta:'2026-12-12T00:00:00'}],events:[{at:'2026-12-10T01:00:00',row:3}]};
 excludeFutureActuals(t);
 assert.equal(t.containers[0].mala,null);assert.equal(t.containers[0].arrival,'2026-12-09T09:00:00');assert.equal(t.containers[0].eta,'2026-12-12T00:00:00');
 assert.equal(t.events.length,0);assert.equal(t.dateWarnings.length,3);assert.equal(t.dateWarnings.find(x=>x.row===19).value,'2027-10-27T00:00:00');
});
test('charts count once per train or train and destination, retaining zero and excluding incomplete routes',()=>{
 const a=(n)=>({operator:'DB',dispatchPrecision:'day',xianBorderDays:n,borderDays:0,dests:[{dest:'Hamburg',complete:true,totalDays:n+10,dateBased:true},{dest:'Warsaw',complete:false,totalDays:99}]});
 const {operators,routes}=trackingChartData([a(3),a(4),a(5),{operator:'RTSB',dests:[{dest:'Warsaw',totalDays:null}]}],'xianBorderDays');
 assert.equal(operators[0].mean,4);assert.equal(operators[0].estimated,3);assert.equal(operators[1].n,0);
 assert.deepEqual(routes.map(x=>[x.name,x.n,x.median,x.p90]),[['DB · 西安 → Hamburg',3,14,15]]);
 assert.equal(trackingChartData([a(3)],'borderDays').operators[0].mean,0);
 assert.match(trackingChartData([a(3)],'borderDays').metric.basis,/哈方口岸实到 → 同一口岸实发/);
 assert.equal(trackingChartData([a(3)],'borderDays').operators[0].estimated,0);
});

test('planning keeps overdue no-arrival in denominator and excludes immature or missing records',()=>{
 const mk=(id,day,asOf,details)=>({id,train_key:id,summary:{name:id,origin:'西安',operator:'DB',departure:day+'T00:00:00',asOf,dests:[{dest:'Hamburg',complete:false,...details}]}});
 const loaded=[
  mk('ontime','2026-11-01','2026-12-09',{complete:true,arrival:'2026-11-18T00:00:00',totalDays:17}),
  mk('late','2026-11-01','2026-12-09',{complete:true,arrival:'2026-11-25T00:00:00',totalDays:24}),
  mk('overdue','2026-11-01','2026-12-09',{}),mk('fresh','2026-12-01','2026-12-09',{}),
  mk('stale','2026-11-01','2026-11-07',{}),
  mk('unknown','2026-11-02','2026-12-09',{complete:true,totalDays:null}),
  mk('later','2026-11-09','2026-12-11',{complete:true,arrival:'2026-12-11T08:00:00',totalDays:32})
 ];
 const [group]=planningGroups([...loaded,loaded[0]],{end:'2026-12-09'});
 assert.equal(group.points.length,7);
 const result=summarizePlan(group.points,20);
 assert.deepEqual(result.counts,{onTime:1,late:1,overdue:2,running:2,unknown:1});
 assert.equal(result.rate,.25);assert.equal(result.median,20.5);assert.equal(result.p80,null);
 assert.equal(result.outcomes.find(x=>x.name==='stale').cutoff,'2026-11-07');
});
test('planning P80 is suppressed with low closure coverage or a small sample',()=>{
 const complete=Array.from({length:10},(_,i)=>({complete:true,elapsed:10+i}));
 assert.equal(summarizePlan(complete,20).p80,17);
 assert.equal(summarizePlan(complete.slice(0,9),20).p80,null);
 assert.equal(summarizePlan([...complete,...Array.from({length:3},()=>({complete:false,age:35}))],20).p80,null);
});
test('stage comparison uses two equal departure periods and matched Mala pairs',()=>{
 const points=[...Array.from({length:3},()=>({departDay:'2026-12-05',border:7,europe:2})),...Array.from({length:3},()=>({departDay:'2026-10-30',border:4,europe:null}))];
 const stages=comparePlanStages(points,'2026-12-09');
 assert.equal(stages[0].delta,3);assert.equal(stages[2].delta,null);
 const box=(a,b)=>({dest:'Hamburg',mala:a,euDeparture:b});
 assert.equal(malaPlanDays([box('2026-12-01T00:00:00','2026-12-03T00:00:00'),box('2026-12-01T00:00:00','2026-12-05T00:00:00')],'Hamburg','2026-12-09'),3);
 assert.equal(malaPlanDays([box('2026-12-01T00:00:00','2026-12-03T00:00:00'),box(null,null),box(null,null)],'Hamburg','2026-12-09'),null);
});

test('RTSB final Mala uses individual actuals only, not through cargo or onward transfer',()=>{
 const t={operator:'RTSB',asOf:'2026-12-09',departure:'2026-11-01T01:00:00',events:[],containers:[]};
 const c={dest:'Malaszewicze',terminal:'AGROSTOP',mala:'2026-11-18T08:00:00',arrival:null,eta:'2026-11-12T00:00:00'};
 assert.deepEqual(destinationArrival(c,t),{at:c.mala,source:'ATA Mala'});
 for(const bad of [{dest:'Hamburg'},{terminal:''},{mala:'2027-10-27T00:00:00'},{mala:'2026-10-21T00:00:00'},{euDeparture:'2026-11-19T00:00:00'},{mala:null}]){
  assert.equal(destinationArrival({...c,...bad},t).at,null);
 }
 assert.equal(destinationArrival(c,{...t,operator:'DB'}).at,null);
 assert.equal(destinationArrival({...c,arrival:'2026-11-20T00:00:00'},t).source,'ATA DEST');
 t.containers=[c,{...c,mala:'2026-11-19T00:00:00'},{...c,dest:'Hamburg'}];
 const summary=summarize(t),m=summary.dests[0],h=summary.dests[1];
 assert.equal(summary.arrived,2);assert.equal(m.complete,true);assert.equal(m.arrival,'2026-11-19T00:00:00');assert.equal(m.malaArrivalFallbacks,2);assert.ok(m.totalDays>17);assert.equal(h.complete,false);
 assert.equal(summary.stages['已到达'],2);assert.equal(summary.stages['马拉待转'],1);
});

test('Hanou joins workbook sheets, deduplicates box history and does not invent a Wuhan dispatch date',()=>{
 const sheets=[
  {name:'班列运踪',rows:[['班列编号','当前位置','追踪时间','始发站','终点站'],['WB-2026-1027-X8015','Duisburg','2026-12-07 20:18:16','吴家山','杜伊斯堡'],['WB-2026-1027-X8015','南阳西','2026-11-05 20:18:16','吴家山','杜伊斯堡']]},
  {name:'班列详情',rows:[['箱号','箱型','上下货站','当前位置','追踪时间','实际抵达时间','状态','预计抵达时间'],['ABCD1234567','40HC','杜伊斯堡','Duisburg DIT','2026-12-07 20:18:16','2026-12-5','到达','2026-12-04'],['ABCD1234567','40HC','杜伊斯堡','南阳西','2026-11-05 20:18:16','--','在途','2026-12-04'],['ABCD1234568','40HC','马拉舍维奇','Mala','2026-12-07 20:18:16','--','在途','2026-12-04']]},
  {name:'异常信息',rows:[['发生时间','箱号','异常内容'],['2026-12-01 10:00:00','ABCD1234568','等待检查'],['2026-12-02 11:00:00','ABCD1234568','检查进展']]},
 ];
 const parsed=parseHanouWorkbook(sheets,{filename:'test.xls'}),[detail]=parsed.trains,summary=summarize(detail);
 assert.equal(parsed.sourceDay,'2026-12-07');assert.equal(summary.origin,'武汉吴家山');assert.equal(summary.dispatchPrecision,'unverified');assert.equal(summary.total,2);assert.equal(summary.arrived,1);assert.equal(summary.dests[0].totalDays,null);assert.equal(summary.dests[1].arrival,null);
 assert.equal(parsed.incidents[0].events.length,2);assert.equal(parsed.incidents[0].closureKnown,false);
 const group=planningGroups([{id:'fixture',summary}],{end:'2026-12-09'});
 assert.ok(group.every(g=>summarizePlan(g.points,20).counts.unknown===1));
 const approved=summarize(parseHanouWorkbook(sheets,{filename:'test.xls',confirmLabel:true}).trains[0]);
 assert.equal(approved.dests[0].totalDays,39);
 assert.equal(approved.dispatchPrecision,'day');
});

test('unfinished progress uses observed points only and keeps it out of completed durations',()=>{
 const recent={at:'2026-12-07T20:18:25',location:'Vyazma'};
 const point=latestReportedPoint([{at:'2026-12-08T10:00:00',location:'ETA Prague'},{at:'2026-12-10T11:00:00',location:'Mala'},recent],'2026-12-09');
 assert.deepEqual(point,{at:recent.at,locations:['Vyazma']});
 const d={dest:'Malaszewicze',complete:false,unfinishedPoint:point};
 const t={asOf:'2026-12-09',planned:'2026-10-20T00:00:00',dispatchPrecision:'day',operator:'汉欧',dests:[d]};
 assert.equal(unfinishedProgress(t,d).elapsed,48);assert.equal(unfinishedProgress(t,d).scope,'未实到箱记录');
 assert.equal(unfinishedProgress({...t,dispatchPrecision:'unverified'},d).elapsed,null);
 assert.equal(unfinishedProgress(t,d,'2026-12-06'),null);
 assert.equal(unfinishedProgress(t,{...d,complete:true}),null);
 const [g]=planningGroups([{summary:t}],{end:'2026-12-09'});
 assert.equal(g.points[0].progress.elapsed,48);assert.equal(summarizePlan(g.points,20).median,null);
});

test('monthly trend uses tenors from the same cohort and the prior three eligible months',()=>{
 const sample=(month,n,days,cutoff='2026-12-07')=>Array.from({length:n},(_,i)=>({id:month+'-'+i,departDay:month+'-01',cutoff,complete:true,elapsed:days,border:days-18,europe:2}));
 const points=[...sample('2026-06',10,20),...sample('2026-07',10,21),...sample('2026-08',10,22),...sample('2026-09',10,24),
  ...sample('2026-10',10,27),...sample('2026-11',3,50),...sample('2026-12',10,50)];
 points.push(...Array.from({length:4},(_,i)=>({id:'October-extra-'+i,departDay:'2026-11-05',cutoff:'2026-12-07',complete:false,age:31})));
 const rows=monthlyTracking(points,'2026-12-08');const m=k=>rows.find(r=>r.month===k);
 assert.equal(m('2026-09').baseline,21);assert.equal(m('2026-09').delta,3);assert.equal(m('2026-09').tone,'slow');
 assert.equal(m('2026-10').tone,'very-slow');
 assert.equal(m('2026-11').status,'样本未成熟');assert.equal(m('2026-11').sample.counts.overdue,4);
 assert.equal(m('2026-12').tone,'neutral');assert.equal(m('2026-12').p80,null);
 assert.equal(m('2026-05').status,'无样本');
 assert.equal(monthlyStageComparison(m('2026-09'))[0].delta,3);
});
test('monthly warning waits for three comparable months and never treats a small single sample as a trend',()=>{
 const points=[{departDay:'2026-10-20',cutoff:'2026-12-07',complete:true,elapsed:31}];
 const rows=monthlyTracking(points,'2026-12-09');
 assert.equal(rows.find(r=>r.month==='2026-10').status,'样本少');
 assert.equal(rows.find(r=>r.month==='2026-10').median,31);
 assert.equal(rows.find(r=>r.month==='2026-10').delta,null);
 assert.equal(offsetMonth('2026-01',-1),'2025-12');
});

test('date presets and custom windows give the plan the exact cohort and a separate equal prior period',()=>{
 const range=trackingDateWindows('2026-11-20','2026-12-09');
 assert.deepEqual(range,{start:'2026-11-20',end:'2026-12-09',span:20,previousStart:'2026-10-31',previousEnd:'2026-11-19'});
 assert.equal(trackingDateWindows('2026-12-19','2026-12-09'),null);
 const make=(date,n,border)=>Array.from({length:n},(_,i)=>({departDay:date,border,id:date+'-'+i}));
 const stats=comparePlanStages([...make('2026-10-31',3,4),...make('2026-11-20',3,7),...make('2026-10-30',4,0)],range.end,new Map(),range.start);
 assert.equal(stats[0].now.n,3);assert.equal(stats[0].previous.n,3);assert.equal(stats[0].delta,3);
 const tr=date=>({id:date,summary:{name:date,operator:'DB',asOf:'2026-12-09',planned:date+'T00:00:00',dests:[{dest:'Hamburg',complete:false}]}});
 const [group]=planningGroups([tr('2026-11-19'),tr('2026-11-20'),tr('2026-12-09'),tr('2026-12-10')],range);
 assert.deepEqual(group.points.map(x=>x.departDay),['2026-11-20','2026-12-09']);
});
test('monthly trend honors the visible dates and preserves complete previous months as a separate baseline',()=>{
 const point=(month,day,n)=>({departDay:month+'-'+day,cutoff:'2026-12-09',complete:true,elapsed:n});
 const many=(m,day,n)=>Array.from({length:12},()=>point(m,day,n));
 const rows=monthlyTracking([...many('2026-07','05',19),...many('2026-08','05',20),...many('2026-09','05',20),...many('2026-10','08',21),...many('2026-10','24',30),...many('2026-11','05',27)],
  '2026-12-09',{displayFrom:'2026-10-22',historyFrom:'2026-01'});
 assert.deepEqual(rows.map(x=>x.month),['2026-10','2026-11','2026-12']);
 assert.equal(rows[0].median,30);assert.equal(rows[0].n,12);assert.equal(rows[0].status,'部分月份');assert.equal(rows[0].delta,null);
 assert.equal(rows[1].delta,7);assert.deepEqual(rows[1].baselineMonths.map(r=>r.month),['2026-08','2026-09','2026-10']);
});
