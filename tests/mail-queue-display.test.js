import test from 'node:test';
import assert from 'node:assert/strict';
import {chinaDayStart,isActiveDelivery,mailQueueTiming} from '../src/mail-queue-display.js';
const now=Date.parse('2026-12-11T07:11:30Z');
const row={status:'scheduled',scheduled_at:'2026-12-11T07:12:02Z'};
const quota={day:chinaDayStart(now),cap:200,used:1};
test('distinguishes earliest eligible Beijing time from actual delivery',()=>{
 assert.match(mailQueueTiming([row],quota,now),/最早可发 12-11 15:12（北京时间）.*剩余 199 \/ 200/);
 assert.match(mailQueueTiming([row],quota,now+120000),/等待后台领取/);
});
test('exhausted CRM capacity shows rollover, not a promise of today delivery',()=>{
 assert.match(mailQueueTiming([row],{...quota,used:201},now),/额度已用完.*剩余 0 \/ 200/);
 assert.doesNotMatch(mailQueueTiming([{...row,scheduled_at:'2026-12-13T01:00:00Z'}],{...quota,used:200},now),/超出部分顺延/);
});
test('unknown or stale quota has no guessed balance and terminal rows stop polling',()=>{
 assert.match(mailQueueTiming([row],null,now),/暂未核实/);
 assert.match(mailQueueTiming([row],quota,Date.parse('2026-12-11T16:01:00Z')),/暂未核实/);
 assert.equal(chinaDayStart(Date.parse('2026-12-11T16:01:00Z')),'2026-12-12T00:00:00+08:00');
 assert.equal(mailQueueTiming([{status:'sent'}],quota,now),'');
 assert.deepEqual(['scheduled','draft','sent','sending','failed','unknown'].filter(status=>isActiveDelivery({status})),['scheduled','sending']);
});
