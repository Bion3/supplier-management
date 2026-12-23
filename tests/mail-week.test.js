import test from 'node:test';
import assert from 'node:assert/strict';
import {weekCapacity} from '../src/mail-week.js';
test('weekly forecast respects China day boundaries and the saved quota',()=>{
 const at=(time,limit=10)=>weekCapacity('2026-12-21',limit,Date.parse(time));
 assert.equal(at('2026-12-21T00:59:59Z').capacity,70);
 assert.deepEqual(at('2026-12-23T01:00:00Z',15),{slots:4,capacity:60,next:'12-24'});
 assert.equal(at('2026-12-27T00:59:59Z').capacity,10);
 assert.deepEqual(at('2026-12-27T01:00:00Z'),{slots:0,capacity:0,next:null});
});
