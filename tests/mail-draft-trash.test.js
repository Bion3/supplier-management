import test from 'node:test';
import assert from 'node:assert/strict';
import {canTrashDraft} from '../src/mail-drafts.js';

test('delete accepts only unscheduled drafts without recent attempt or provider evidence',()=>{
 assert.equal(canTrashDraft({status:'draft'}),true);
 for(const status of ['scheduled','sending','sent','unknown','failed'])assert.equal(canTrashDraft({status}),false);
 for(const key of ['scheduled_at','send_started_at','sent_at','attempt_id','message_id'])assert.equal(canTrashDraft({status:'draft',[key]:'present'}),false);
});
