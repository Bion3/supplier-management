import test from 'node:test';
import assert from 'node:assert/strict';
import {collectNotices} from '../server/inbox-notices.js';

test('supplemental pages read only daemon bodies, skip inbox and repeated ids',async()=>{
 const calls=[],saved=[];
 const result=await collectNotices({seen:new Set(['inbox']),remaining:()=>60000,save:async rows=>saved.push(...rows),
  mail:async path=>{
   calls.push(path);
   if(path==='messages?page_size=20')return {items:['inbox','other'],has_more:true,page_token:'second'};
   if(path.endsWith('page_token=second'))return {items:['other',{message_id:'notice'}],has_more:false};
   const id=path.split('/')[1].split('?')[0];
   return {message:{message_id:id,head_from:{mail_address:id==='notice'?'mailer-daemon@feishu.cn':'test@example.test'}}};
  }});
 assert.deepEqual(result,{checked:2,notices:1});
 assert.equal(saved[0].message_id,'notice');
 assert.deepEqual(calls.filter(c=>c.includes('plain_text_full')),['messages/notice?format=plain_text_full']);
});
test('supplemental scan leaves time to finish the original sync',async()=>{
 assert.deepEqual(await collectNotices({remaining:()=>19000,mail:()=>assert.fail()}),{checked:0,notices:0});
});
