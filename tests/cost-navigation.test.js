import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {priceSectionName} from '../src/cost-navigation.js';
import {taskURL} from '../src/workspace-model.js';
const source=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');

test('one shared price switcher replaces hand-written price module tabs while existing links stay valid',()=>{
 const pages=['fcl-rail','rail-rates','rates','trucking','container-rental','overseas-delivery','pickup-rates'];
 const nav=source('src/nav.js'),overview=source('pricing.html');
 for(const name of pages){
  const url='/'+name+'.html';
  assert.doesNotMatch(source(name+'.html'),/aria-label="价格模块"/);
  assert(priceSectionName(url));
  assert(overview.includes('href="'+url));
  assert.equal(taskURL(url,'https://crm.example'),url);
 }
 assert.match(nav,/context.className='cost-price-nav'/);
 assert.doesNotMatch(nav,/nav-subgroup|价格库总览/);
 assert.match(source('overseas-delivery.html'),/aria-label="配送分类"/);
});
