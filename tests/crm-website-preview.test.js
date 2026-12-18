import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeCrmWebsite,crmWebsiteCandidates,crmUnverifiedDomainHints,websiteForPreview,publicCrmContactCandidates} from '../src/crm-website-enrichment.js';
import {createCrmWebsitePreview} from '../server/crm-website-preview.js';
import {researchWebsite} from '../server/lead-website-research.js';

test('known websites work without a map or exhibition ID; email domains are not guessed',()=>{
 const c={source_refs:['KEYLEAD-20261218',{website:'logistics-demo.com'},{website:'https://www.logistics-demo.com/'},{provider:'google_places',website:'https://unconfirmed.com'},{url:'https://ignored.com/'}]};
 assert.deepEqual(crmWebsiteCandidates(c).map(x=>x.url),['https://logistics-demo.com/']);
 assert.equal(websiteForPreview(c),'https://logistics-demo.com/');
 assert.equal(websiteForPreview({source_refs:['import'],email:'office@logistics-demo.com'}),null);
 for(const s of ['http://abc.com','https://127.0.0.1','localhost','https://who@abc.com','https://linkedin.com/company/a','https://example.internal','//abc.com','https://abc.com:81/'])assert.equal(normalizeCrmWebsite(s),null,s);
});
test('multiple different domains are held for review; explicitly confirmed website takes priority',()=>{
 const c={source_refs:[{website:'https://a.com/'},{website:'https://b.com/'}]};
 assert.equal(websiteForPreview(c),null);
 c.source_refs[1].crm_website=true;
 assert.equal(websiteForPreview(c),'https://b.com/');
 assert.equal(websiteForPreview(c,'https://c.com/'),'https://c.com/');
});
test('only missing, public company contacts with evidence are shown; old invalid values are not revived',()=>{
 const rows=[
  ['email','sales@logistics-demo.com','official_website'],
  ['email','sales@tracker.net','official_website'],
  ['email','jane@logistics-demo.com','official_website'],
  ['email','office@logistics-demo.com','official_website'],
  ['phone','+49 40 555 1234','official_website_tel_link'],
  ['phone','+49 40 555 9988','official_website'],
 ].map(([type,value,source_type])=>({type,value,source_type,source_url:'https://www.logistics-demo.com/contact'}));
 const result=publicCrmContactCandidates(rows,'https://logistics-demo.com/',[{channel:'邮箱',value:'OFFICE@logistics-demo.com',status:'失效'}]);
 assert.deepEqual(result.map(x=>x.value),['sales@logistics-demo.com','+49 40 555 1234']);assert.ok(result.every(x=>x.status==='待核实'&&!x.email_allowed));
 assert.deepEqual(publicCrmContactCandidates(rows,'https://logistics-demo.com/',[{channel:'电话',value:'+49 40 555 5432',status:'有效'}]).map(x=>x.type),['email','email']);
});
test('public website extraction picks contact pages and keeps exact source links',async()=>{
 const site='https://logistics-demo.com/';
 const result=await researchWebsite(site,{requestRead:async u=>u.pathname==='/'?'<a href="/kontakty">Kontakt</a>':'<a href="mailto:sales@logistics-demo.com">Mail</a><a href="tel:+49405551234">Phone</a>'});
 assert.equal(result.checked_pages,2);
 assert.deepEqual(publicCrmContactCandidates(result.contacts,site,[]).map(x=>x.source),[site+'kontakty',site+'kontakty']);
});
test('50-company preview matrix exercises all outcomes without writing or sending',async()=>{
 const cases=['found','checked','no_website','review','failed','complete','forbidden','missing'];
 function createFixture(i){
  const expected=cases[i%cases.length];
  const state={calls:[],researched:0};
  const endpoint=createCrmWebsitePreview({
   check:async(token)=>expected!=='forbidden'&&token==='ok',
   fetcher:async(url,options)=>{
    state.calls.push([url,options]);const path=new URL(url);
    if(path.pathname.endsWith('freight_companies')){
     if(expected==='missing')return Response.json([]);
     const source_refs=expected==='no_website'?['KEYLEAD-20261218']:expected==='review'?[{website:'https://first-logistics.com'},{website:'https://another-business.com'}]:[{website:'https://logistics-demo.com'}];
     return Response.json([{id:'keylead-'+i,company_name:'Fixture '+i,source_refs}]);
    }
    return Response.json(expected==='complete'?[{channel:'邮箱',value:'office@logistics-demo.com',status:'有效'},{channel:'电话',value:'+49405551234',status:'有效'}]:[]);
   },
   research:async website=>{state.researched++;
    if(expected==='failed')throw Error('Timeout');
    return {evidence:[{url:website}],contacts:expected==='found'?[{type:'email',value:'sales@logistics-demo.com',source_url:website}]:[]};
   },
  });
  return {expected,endpoint,state};
 }
 for(let i=0;i<50;i++){
  const {expected,endpoint,state}=createFixture(i);
  const req=new Request('https://crm.eurasiago.com/api/lead-enrich',{headers:{Authorization:'Bearer ok'}});
  const res=await endpoint(req,{company_id:'keylead-'+i});
  if(expected==='forbidden'||expected==='missing')assert.equal(res.status,expected==='forbidden'?401:404);
  else assert.equal((await res.json()).state,expected);
  assert.equal(state.researched,Number(['found','checked','failed'].includes(expected)));
  assert.ok(state.calls.every(([url,opts])=>!opts.method&&opts.headers.Authorization==='Bearer ok'&&url.includes('/rest/v1/freight_')));
 }
});

test('work email domain is suggestion only, consumer and invalid addresses never qualify',()=>{
 const contacts=[
  {channel:'邮箱',value:'office@sample-freight.com',status:'待核实'},
  {channel:'邮箱',value:'hello@gmail.com',status:'有效'},
  {channel:'邮箱',value:'hello@stale-domain.com',status:'失效'},
 ];
 assert.deepEqual(crmUnverifiedDomainHints(contacts).map(h=>[h.url,h.confirmed]),[['https://sample-freight.com/',false]]);
 assert.equal(websiteForPreview({source_refs:[],contacts}),null);
});

test('dialog caps the batch and asks for explicit website confirmation when candidates conflict',async()=>{
 const {installCrmWebsitePreview}=await import('../src/crm-website-preview-ui.js');
 class Element{
  constructor(tag,id){this.tag=tag;this.id=id;this.children=[];}
  append(...items){this.children.push(...items);}
  replaceChildren(...items){this.children=[...items];}
  addEventListener(){}
  showModal(){this.open=true;}
 }
 const ids=Object.fromEntries(['crm-website-preview','crm-website-preview-selected','crm-website-preview-results','crm-website-preview-status','crm-website-preview-title','crm-website-preview-run'].map(id=>[id,new Element('el',id)]));
 globalThis.document={createElement:t=>new Element(t),createTextNode:t=>t,getElementById:id=>ids[id]};
 try{
  const calls=[];
  const companies=Array.from({length:51},(_,i)=>({id:'id-'+i,company_name:'货代 '+i,region:'中国 上海',source_refs:i===0?[{website:'https://my-freight.com'},{website:'https://other-freight.com'}]:[]}));
  let active=0,peak=0;
  installCrmWebsitePreview({selected:async()=>companies,request:async(path,opts)=>{
   active++;peak=Math.max(peak,active);await Promise.resolve();active--;
   calls.push([path,JSON.parse(opts.body)]);
   return {state:'review',candidates:[{url:'https://verified-later.com/',source:'候选'}],contacts:[]};
  }});
  await ids['crm-website-preview-selected'].onclick();
  assert.equal(ids['crm-website-preview-results'].children.length,50);
  assert.match(ids['crm-website-preview-status'].textContent,/50/);
  assert.equal(calls.length,0);
  await ids['crm-website-preview-run'].onclick();
  assert.equal(calls.length,50);assert.equal(peak,3);
  assert.ok(calls.every(([path,body])=>path==='/api/lead-enrich'&&body.action==='preview-crm-website'&&!body.website));
 }finally{delete globalThis.document;}
});
