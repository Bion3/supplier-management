import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {enterpriseRecordUrl} from '../src/enterprise-group.js';
import {taskURL} from '../src/workspace-model.js';

test('both group member links preserve the focused record in the task shell',()=>{
 const origin='https://crm.example.test';
 assert.equal(taskURL(enterpriseRecordUrl('customer','company/x &y'),origin),'/crm.html?company=company%2Fx%20%26y');
 assert.equal(taskURL(enterpriseRecordUrl('supplier','00000000-0000-4000-8000-000000000001'),origin),'/?supplier=00000000-0000-4000-8000-000000000001');
});

test('customer and supplier use the same opt-in group dialog',()=>{
 const file=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8');
 assert.match(file('crm.html'),/id="open-enterprise-group"[^>]*disabled/);
 assert.match(file('src/crm.js'),/openEnterpriseGroup\('customer',c\.id,c\.company_name\)/);
 assert.match(file('src/app.js'),/openEnterpriseGroup\('supplier',s\.id,s\.name\)/);
});
