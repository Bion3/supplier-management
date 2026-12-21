import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';

const source=readFileSync(new URL('../src/crm-development.js',import.meta.url),'utf8').replace(/^import .*;\n/gm,'').replace(/export /g,'');
function setup({prepare=async()=>{},request=async()=>({added:1}),rows=2}={}){
 const nodes=new Map(),get=id=>{if(!nodes.has(id))nodes.set(id,{disabled:false,textContent:''});return nodes.get(id);};
 const log=[],progress={active:false,start(){this.active=true;log.push('start');},begin(){},finish(r){log.push(r);},complete(){this.active=false;log.push('complete');},interrupt(e){this.active=false;log.push(e);}};
 let user={id:'a'},epoch=1,refreshes=0,renders=0;
 const companies=Array.from({length:rows},(_,i)=>({id:String(i),company_name:'C'+i,_enrichment_state:'uncollected',source_refs:[{lead_id:String(i),website:'https://company.test'}]}));
 const ctx={prepareSelection:prepare,getCompanies:()=>companies,getContacts:()=>[],selected:new Set(companies.map(c=>c.id)),getEpoch:()=>epoch,refresh:async()=>{refreshes++;epoch++;},render:()=>renders++,open(){}};
 const sandbox=vm.createContext({document:{getElementById:get},installContactProgress:()=>progress,currentUser:()=>user,appRequest:request});
 vm.runInContext(source+'\nthis.install=installDirectDevelopment;',sandbox);
 const controller=sandbox.install(ctx);
 return {run:()=>get('complete-selected-contacts').onclick(),single:()=>controller.complete(companies[0],{disabled:false}),get,log,progress,switchUser:()=>{user={id:'b'};},changeScope:()=>epoch++,changeSelection:()=>ctx.selected.delete('0'),get refreshes(){return refreshes;},get renders(){return renders;}};
}

test('batch preparation locks immediately and completion refreshes once',async()=>{
 let release,calls=0;const ready=new Promise(r=>{release=r;});
 const h=setup({prepare:()=>ready,request:async()=>{calls++;return {added:1};}});
 const first=h.run();assert.equal(h.get('complete-selected-contacts').disabled,true);
 await h.run();release();await first;
 assert.equal(calls,2);assert.equal(h.log.filter(x=>x==='start').length,1);
 assert.equal(h.refreshes,1);assert.equal(h.renders,1);assert.equal(h.progress.active,false);
});

test('changing filters while selection prepares stops before any request',async()=>{
 let release,calls=0;const ready=new Promise(r=>{release=r;});
 const h=setup({prepare:()=>ready,request:async()=>{calls++;return {};}});
 const run=h.run();h.changeScope();release();await run;
 assert.equal(calls,0);assert.equal(h.refreshes,0);assert.equal(h.get('complete-selected-contacts').disabled,false);
 assert.match(h.get('crm-completion-notice').textContent,/范围已变化/);
});

test('switching accounts during a request stops remaining customers',async()=>{
 let release,entered,calls=0;const ready=new Promise(r=>{release=r;}),started=new Promise(r=>{entered=r;});
 const h=setup({request:async()=>{calls++;entered();await ready;return {added:1};}});
 const run=h.run();await started;h.switchUser();release();await run;
 assert.equal(calls,1);assert.equal(h.refreshes,0);assert.equal(h.progress.active,false);
 assert(h.log.some(x=>typeof x==='string'&&x.includes('已停止后续补全')));
});

test('single completion refreshes once and preserves the server skip reason',async()=>{
 const h=setup({request:async()=>({skipped:true,reason:'任务已排队'})});await h.single();
 assert.equal(h.refreshes,1);assert.equal(h.renders,1);
 assert.equal(h.log.find(x=>x?.skipped).reason,'任务已排队');
 assert.match(h.get('crm-completion-notice').textContent,/任务已排队/);
});

test('preparation failure releases the button for retry',async()=>{
 const h=setup({prepare:async()=>{throw Error('读取失败');}});await h.run();
 assert.equal(h.get('complete-selected-contacts').disabled,false);assert.equal(h.refreshes,0);
 assert.equal(h.get('crm-completion-notice').textContent,'读取失败');
});

test('changing selected customers during preparation cancels the prepared batch',async()=>{
 let release,calls=0;const ready=new Promise(r=>{release=r;});
 const h=setup({prepare:()=>ready,request:async()=>{calls++;return {};}});
 const run=h.run();h.changeSelection();release();await run;
 assert.equal(calls,0);assert.equal(h.refreshes,0);assert.match(h.get('crm-completion-notice').textContent,/范围已变化/);
});
