import {handleCallback,send as enqueue} from '@vercel/queue';
import {makeInboxService,InboxAuthorizationError} from '../server/inbox-service.js';
export const maxDuration=150;
export const POST=handleCallback(async(message)=>{try{await makeInboxService({enqueue}).sync({backfill:message?.backfill===true});}catch(e){if(!(e instanceof InboxAuthorizationError))throw e;}});
