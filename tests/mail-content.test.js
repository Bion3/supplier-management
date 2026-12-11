import test from 'node:test';
import assert from 'node:assert/strict';
import {packRich,mailContent,personaliseBody,editorHTML,RICH_PREFIX,safeURL} from '../src/mail-content.js';
import {validateMail} from '../src/mail-model.js';
import {makeService} from '../server/mail-service.js';
import {makeWorker} from '../server/mail-worker.js';
const rich=()=>packRich([{tag:'p',style:{fontFamily:'Georgia',fontSize:'24px',color:'#123456',textAlign:'center'},children:[{tag:'b',children:['您好 {{company}} / {{name}}']}]},{tag:'img',src:'https://example.com/banner.png',alt:'线路图',width:320}]);
test('rich templates retain formatting and images through stored body and personalised preview',()=>{const body=personaliseBody(rich(),{company_name:'客户 "A" <img onerror=bad>'},{name:'王\\总'}),m=mailContent(body);assert.match(m.html,/font-family:Georgia;font-size:24px;color:#123456;text-align:center/);assert.match(m.html,/width="320"/);assert.match(m.html,/&lt;img onerror=bad&gt;/);assert.match(m.text,/王\\总/);assert.doesNotThrow(()=>validateMail('主题',body));assert.equal(editorHTML(body).includes('{{company}}'),false);});
test('legacy text including literal HTML is never interpreted as rich content',()=>{assert.deepEqual(mailContent('<b>正文</b>'),{text:'<b>正文</b>'});assert.equal(editorHTML('<b>正文</b>'),'&lt;b&gt;正文&lt;/b&gt;');});
test('blank contact names produce a clean greeting in plain and rich mail',()=>{assert.match(personaliseBody('Hello {{name}},\n\nThank you',{},{}),/^Hello,\n/);assert.match(personaliseBody('您好{{name}}，请查看',{},{}),/^您好，请查看/);const formatted=mailContent(personaliseBody(packRich([{tag:'p',children:['Hello {{name}},'] }]),{},{}));assert.match(formatted.text,/Hello,/);assert.doesNotMatch(formatted.text,/Hello\s+,/);});
test('untrusted rich input cannot inject tags, attributes, css or executable urls',()=>{assert.throws(()=>packRich([{tag:'script',children:['bad']} ]));assert.throws(()=>packRich([{tag:'img',src:'javascript:alert(1)'}]));assert.throws(()=>packRich([{tag:'a',href:'data:text/html,bad'}]));assert.equal(safeURL('https://user:password@example.com/a',true),'');const m=mailContent(packRich([{tag:'span',style:{position:'fixed',fontFamily:'url(https://evil)',color:'red; background:url(x)'},onclick:'bad',children:['<script>bad</script>']} ]));assert.equal(m.html.includes('onclick'),false);assert.equal(m.html.includes('position'),false);assert.match(m.html,/&lt;script&gt;/);});
test('blank rich drafts, malformed and oversize documents are rejected before sending',()=>{assert.throws(()=>validateMail('主题',packRich([{tag:'div',children:[{tag:'br'}]}])));assert.throws(()=>mailContent(RICH_PREFIX+'{bad'));assert.throws(()=>packRich(['x'.repeat(20000)]));assert.throws(()=>validateMail('主题',rich()),/变量/);});
test('both immediate and scheduled transports receive identical HTML and plain text alternatives',async()=>{const body=personaliseBody(rich(),{company_name:'公司'},{name:'联系人'}),row={id:'12345678-1234-1234-1234-123456789012',status:'draft',purpose:'测试',recipient:'benjamin@eurasiago.com',subject:'主题',body,scheduled_at:'2026-01-01T00:00:00Z'};const sent=[];const createTransport=()=>({sendMail:async data=>{sent.push(data);return {accepted:[row.recipient],messageId:'mock'};},close(){}});const service=makeService({password:'fixture',createTransport,fetcher:async(url,opts)=>Response.json(url.endsWith('/auth/v1/user')?{id:'u'}:url.includes('freight_mail_access')?[{user_id:'u'}]:[{...row,...(opts.method==='PATCH'?JSON.parse(opts.body):{})}])});await service.send(row.id,'fixture');const worker=makeWorker({password:'fixture',secret:'fixture',createTransport,enqueue:async()=>{},fetcher:async()=>Response.json({row})});await worker({id:row.id});assert.equal(sent.length,2);for(const mail of sent){assert.deepEqual({text:mail.text,html:mail.html},mailContent(body));assert.equal(mail.to,row.recipient);assert.equal(mail.html.includes(RICH_PREFIX),false);}});

const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO9sWfQAAAAASUVORK5CYII=';
const asset={id:'a'.repeat(64),mime:'image/png',data:png};
const inlineBody=()=>packRich([{tag:'p',children:['运输方案 ',{tag:'img',asset:asset.id,alt:'路线图',width:480}]},{tag:'img',asset:asset.id}]);
test('inline images store only asset references and never allow arbitrary sources as inline data',()=>{
 const body=inlineBody();
 assert(!body.includes(png));assert.match(editorHTML(body),/data-mail-asset=/);assert.doesNotMatch(mailContent(body).html,/cid:|data:image/);
 assert.match(mailContent(body).text,/\[路线图\]/);
 assert.match(personaliseBody(body,{},{}),/asset/);
 assert.throws(()=>packRich([{tag:'img',asset:'../secret'}]));
 assert.throws(()=>packRich([{tag:'img',src:'data:image/svg+xml;base64,AAAA'}]));
 assert.throws(()=>packRich(Array.from({length:5},()=>({tag:'img',asset:asset.id}))),/4 张/);
});

test('both sending paths embed the same picture once and generate multipart/related without SMTP',async()=>{
 const {default:nodemailer}=await import('nodemailer');
 const row={id:'12345678-1234-1234-1234-123456789012',status:'draft',purpose:'测试',recipient:'benjamin@eurasiago.com',subject:'Inline example',body:inlineBody(),scheduled_at:'2026-01-01T00:00:00Z'};
 const sent=[],db=[];
 const createTransport=()=>({sendMail:async mail=>{sent.push(mail);return {accepted:[row.recipient],messageId:'mock'};}});
 const service=makeService({password:'fixture',createTransport,fetcher:async(url,opts)=>{
  db.push(url);return Response.json(url.endsWith('/auth/v1/user')?{id:'u'}:url.includes('freight_mail_access')?[{user_id:'u'}]:url.includes('freight_mail_inline_assets')?[asset]:[{...row,...(opts.method==='PATCH'?JSON.parse(opts.body):{})}]);
 }});
 await service.send(row.id,'fixture');
 await makeWorker({password:'fixture',secret:'fixture',createTransport,enqueue:async()=>{},fetcher:async url=>{db.push(url);return Response.json(url.endsWith('_inline_assets')?[asset]:{row});}})({id:row.id});
 assert.equal(sent.length,2);assert.equal(db.filter(u=>u.includes('inline_assets')).length,2);
 for(const mail of sent){
  assert.equal(mail.attachments.length,1);
  const attachment=mail.attachments[0];
  assert.equal(mail.html.split('cid:'+attachment.cid).length-1,2);
  assert.equal(attachment.content.toString('base64'),png);
  assert(!mail.html.includes(png));
  const transport=nodemailer.createTransport({streamTransport:true,buffer:true,disableFileAccess:true,disableUrlAccess:true});
  const mime=(await transport.sendMail(mail)).message.toString();
  assert.match(mime,/multipart\/related/);assert.match(mime,/Content-Type: image\/png/);
  assert(mime.replace(/\r?\n[ \t]+/g,' ').includes('Content-ID: <'+attachment.cid+'>'));
 }
});

test('a missing image stops SMTP and cannot silently send a stripped body',async()=>{
 const row={id:'12345678-1234-1234-1234-123456789012',status:'draft',purpose:'测试',recipient:'benjamin@eurasiago.com',subject:'Inline example',body:inlineBody(),scheduled_at:'2026-01-01T00:00:00Z'};
 const createTransport=()=>{assert.fail('SMTP started with a missing asset');};
 const service=makeService({password:'fixture',createTransport,fetcher:async url=>Response.json(url.endsWith('/auth/v1/user')?{id:'u'}:url.includes('freight_mail_access')?[{user_id:'u'}]:url.includes('freight_mail_inline_assets')?[]:[row])});
 await assert.rejects(service.send(row.id,'fixture'),/正文图片不存在/);
 const actions=[];
 await makeWorker({password:'fixture',secret:'fixture',createTransport,enqueue:async()=>{},fetcher:async(url,opts)=>{actions.push(JSON.parse(opts.body));return Response.json(url.endsWith('_inline_assets')?[]:{row});}})({id:row.id});
 assert.equal(actions.at(-1).p_action,'finish');
 assert.equal(actions.at(-1).p_result.status,'failed');
});

test('keeps an animated GIF byte-for-byte in CID MIME and rejects corrupt animation',async()=>{
 const { inspectMailGif }=await import('../src/mail-gif.js');
 const { deliveryContent }=await import('../server/mail-delivery-content.js');
 const { default:nodemailer }=await import('nodemailer');
 const gif=Buffer.from('R0lGODlhAgACAIEAAP8AAAAAAAAAAAAAACH/C05FVFNDQVBFMi4wAwEAAAAh+QQADAAAACwAAAAAAgACAAAIBgABCAQQEAAh+QQBEgABACwAAAAAAgACAIEAAP8AAAAAAAAAAAAIBgABCAQQEAA7','base64');
 assert.deepEqual(inspectMailGif(gif),{width:2,height:2,frames:2});
 assert.throws(()=>inspectMailGif(gif.subarray(0,-1)),/GIF 文件/);
 const row={id:'b'.repeat(64),mime:'image/gif',data:gif.toString('base64')};
 const body=packRich([{tag:'img',asset:row.id}]);
 const m=await deliveryContent(body,async()=>[row]);
 assert.match(m.html,/cid:/);
 assert.equal(m.attachments[0].contentType,'image/gif');
 assert.match(m.attachments[0].filename,/\.gif$/);
 assert.deepEqual(m.attachments[0].content,gif);
 const transport=nodemailer.createTransport({streamTransport:true,buffer:true});
 const mime=(await transport.sendMail({...m,from:'x@example.test',to:'y@example.test',subject:'test'})).message.toString();
 assert.match(mime,/Content-Type: image\/gif/);
 assert(mime.replace(/\s+/g,'').includes(row.data));
 const second={...row,id:'c'.repeat(64)};
 await assert.rejects(deliveryContent(packRich([{tag:'img',asset:row.id},{tag:'img',asset:second.id}]),async()=>[row,second]),/一张 GIF/);
});
