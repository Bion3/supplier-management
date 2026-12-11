import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {bulkReviewDecision,BULK_REVIEW_LIMIT} from '../src/mail-drafts.js';

test('bulk review separates confirmed unsent and failure before SMTP',()=>{
 const picture='正文图片无法读取，请核对图片后重新建立草稿。';
 assert.equal(bulkReviewDecision({status:'unknown'},'unknown'),'confirmed_unsent');
 assert.equal(bulkReviewDecision({status:'unknown',send_stage:'submitting'},'unknown'),'confirmed_unsent');
 assert.equal(bulkReviewDecision({status:'unknown'},''),null);
 assert.equal(bulkReviewDecision({status:'unknown'},'failed'),null);
 assert.equal(bulkReviewDecision({status:'failed',error:picture},'failed'),'prepare_failed');
 assert.equal(bulkReviewDecision({status:'failed',send_stage:'preparing'},'failed'),'prepare_failed');
 assert.equal(bulkReviewDecision({status:'failed',send_stage:'submitting'},'failed'),null);
 for(const marker of [{sent_at:'today'},{message_id:'provider-id'},{send_stage:'accepted'},{delivery_status:'bounce_hard'}]){
  assert.equal(bulkReviewDecision({status:'unknown',...marker},'unknown'),null);
 }
 assert.equal(bulkReviewDecision({status:'scheduled'},'unknown'),null);
 assert.equal(BULK_REVIEW_LIMIT,200);
});
test('bulk review keeps both unsent statuses in the audit flow',()=>{
 const sql=readFileSync(new URL('../supabase/migrations/20261211092000_mail_bulk_review.sql',import.meta.url),'utf8');
 assert.match(sql,/owner_id=actor for update/);
 assert.match(sql,/p_decision not in \('confirmed_unsent','prepare_failed'\)/);
 assert.match(sql,/perform public\.freight_mail_review\(/);
 assert.match(sql,/revoke all .* public, anon, authenticated/);
 assert.doesNotMatch(sql,/update\s+public\.freight_mail_messages|mail_queue/i);
});