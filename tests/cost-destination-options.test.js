import test from 'node:test';
import assert from 'node:assert/strict';
import {buildDestinationMenu,classifyQuoteDestination,destinationChoices} from '../src/cost-destination-options.js';
const row=(id,destination,status='confirmed',extra={})=>({id,destination,status,...extra});
test('common stations start the menu, only from the selected price library',()=>{
 const names=destinationChoices([row('a','汉堡'),row('b','华沙'),row('c','未识别车站'),row('d','莫斯科','draft'),row('e','布达佩斯'),row('f','维也纳','confirmed',{supersedes_id:'e'})],'fcl');
 const menu=buildDestinationMenu(names);
 assert.deepEqual(menu.common,['华沙','汉堡']);
 assert.equal(menu.matched,4);
 assert.equal(menu.regions.at(-1)[0],'未分类');
 assert.deepEqual(menu.regions.flatMap(([,countries])=>countries.flatMap(([,stations])=>stations)),['维也纳','未识别车站']);
});
test('searches Chinese, English and local station names without altering saved labels',()=>{
 const names=['华沙','马拉舍维奇','HAMBURG','Hamburg（备选）','杜伊斯堡','维也纳'];
 assert.deepEqual(buildDestinationMenu(names,'Poland').common,['华沙','马拉舍维奇']);
 assert.deepEqual(buildDestinationMenu(names,'Małaszewicze').common,['马拉舍维奇']);
 assert.deepEqual(buildDestinationMenu(names,'Duisburg').common,['杜伊斯堡']);
 assert.deepEqual(buildDestinationMenu(names,'汉堡').common,['HAMBURG']);
 assert.equal(buildDestinationMenu(names,'汉堡').matched,2);
 assert.deepEqual(classifyQuoteDestination('HAMBURG'),{region:'欧洲',country:'德国'});
 assert.equal(buildDestinationMenu(names,'没录价').matched,0);
});
test('mixed routes are not pinned as a single common station',()=>{
 assert.deepEqual(buildDestinationMenu(['华沙 / 汉堡','欧亚未分类']).common,[]);
});
