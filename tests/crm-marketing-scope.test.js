import test from 'node:test';
import assert from 'node:assert/strict';
import {marketingScope,marketingCountries,marketingBreakdown} from '../src/crm-marketing-import.js';
const rows=[
 {company_id:'a',region:'德国',lane:'欧洲',reason:null},
 {company_id:'b',region:'波兰',lane:'欧洲',reason:'邮箱停发'},
 {company_id:'c',region:'哈萨克斯坦',lane:'中亚',reason:null},
 {company_id:'d',region:'俄罗斯',lane:null,reason:'区域不匹配'},
 {company_id:'e',region:'伊朗',lane:null,reason:'区域不匹配'},
 {company_id:'f',region:'中国',lane:null,reason:'区域不匹配'},
 {company_id:'g',region:'波兰',lane:'欧洲',reason:null}
];
test('country narrowing never substitutes business-region tags or expands selection',()=>{
 assert.deepEqual(marketingScope(rows,'欧洲','波兰').map(r=>r.company_id),['b','g']);
 assert.deepEqual(marketingScope(rows,'欧洲','俄罗斯'),[]);
 assert.deepEqual(marketingScope(rows,'中亚').map(r=>r.company_id),['c']);
});
test('country options use only server-supported lanes and selected records',()=>{
 const counts=Object.fromEntries(marketingCountries(rows,'欧洲'));
 assert.deepEqual(counts,{'德国':1,'波兰':2});
 assert.deepEqual(Object.fromEntries(marketingCountries(rows,'中亚')),{'哈萨克斯坦':1});
 assert.equal(marketingCountries(rows).length,3);
});
test('summary separates eligibility from region coverage',()=>{
 assert.deepEqual(marketingBreakdown(rows),[
 {lane:'欧洲',total:3,eligible:2},{lane:'中亚',total:1,eligible:1},{lane:'其他/待审核',total:3,eligible:0}
 ]);
});
test('country selection triggers authoritative re-preview and confirms only that exact subset',async()=>{
 const {installMarketingImport}=await import('../src/crm-marketing-import.js');
 class Element{
  constructor(){this.children=[];this.value='';this.open=false;this.hidden=false;this.disabled=false;this.textContent='';}
  append(...children){this.children.push(...children);}
  replaceChildren(...children){this.children=children;this.value=children[0]?.value||'';}
  get options(){return this.children;}
  addEventListener(){}
  reset(){}
  showModal(){this.open=true;}
  close(){this.open=false;this.onclose?.();}
 }
 const els=new Map();
 const get=id=>{if(!els.has(id))els.set(id,new Element());return els.get(id)};
 const doc=globalThis.document,option=globalThis.Option;
 globalThis.document={getElementById:get,createElement:()=>new Element()};
 globalThis.Option=class{constructor(text,value){this.text=text;this.value=value;}};
 const calls=[];
 try{
  installMarketingImport({selected:()=>rows.map(r=>r.company_id),user:()=>42,request:async(_,opts)=>{
   const body=JSON.parse(opts.body);calls.push(body);
   if(body.p_preview)return {added:1};
   return {week:'2026-12-21',rows:rows.filter(r=>body.p_ids.includes(r.company_id))};
  }});
  await get('marketing-selected').onclick();
  get('marketing-import-lane').value='欧洲';get('marketing-import-lane').onchange();
  await new Promise(resolve=>setImmediate(resolve));
  get('marketing-import-country').value='波兰';get('marketing-import-country').onchange();
  await new Promise(resolve=>setImmediate(resolve));
  get('marketing-import-evidence').value='已确认业务营销许可';
  await get('marketing-import-form').onsubmit({preventDefault(){}});
  assert.deepEqual(calls[2].p_ids,['b','g']);
  assert.deepEqual(calls[3].p_ids,['b','g']);
  assert.deepEqual(calls[3].p_preview.rows.map(r=>r.company_id),['b','g']);
  assert.equal(calls[3].p_preview.rows[0].reason,'邮箱停发');
 }finally{globalThis.document=doc;globalThis.Option=option;}
});
