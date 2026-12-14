import test from 'node:test';
import assert from 'node:assert/strict';
import {publicationBadge} from '../src/purchase-selling-prices.js';
test('public price states follow actual publication and price',()=>{
 const q={unit_price_low:'6435',unit_price_high:6435,valid_from:'2026-12-01',valid_until:'2026-12-31'};
 const state=(quote,amount=6435)=>publicationBadge(quote,{amount},'2026-12-14')[0];
 assert.equal(state(q),'live');
 assert.equal(state(q,6600),'changed');
 assert.equal(state(undefined),'none');
 assert.equal(state(null),'unknown');
 assert.equal(state({...q,valid_from:'2026-12-20'}),'future');
 assert.equal(state({...q,valid_until:'2026-12-10'}),'none');
});