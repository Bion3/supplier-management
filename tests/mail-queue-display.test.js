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

test('暂停时不显示等待领取，过期后恢复，审计区分未知和失败',async()=>{
 const {deliveryAuditText,mailQueueTiming}=await import('../src/mail-queue-display.js');
 const now=Date.parse('2026-12-14T01:00:00Z');
 const health={paused_until:'2026-12-14T01:30:00Z',accepted:2,failed:3,unknown:1};
 const rows=[{status:'scheduled',scheduled_at:'2026-12-14T00:59:00Z'}];
 assert.match(deliveryAuditText(health,now),/09:30.*失败 3，结果未知 1/);
 assert.doesNotMatch(mailQueueTiming(rows,{health},now),/等待后台领取/);
 assert.match(mailQueueTiming(rows,{health},now+1800000),/等待后台领取/);
});
