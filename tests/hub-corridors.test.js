import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {renderHubCorridors} from '../scripts/render-hub-corridors.mjs';

test('homepage contains nine bilingual corridor summaries without a map workload',()=>{
 const source=readFileSync(new URL('../hub.html',import.meta.url),'utf8');
 const rendered=renderHubCorridors(source);
 assert.equal((rendered.match(/data-corridor-id=/g)||[]).length,9);
 assert.equal((rendered.match(/class="hub-corridor-zh"/g)||[]).length,9);
 assert.equal((rendered.match(/class="hub-corridor-en"/g)||[]).length,9);
 assert.match(rendered,/href="\/logistics-map\.html"/);
 assert.doesNotMatch(rendered,/hub-map\.js|hub-route-map|logistics-world\.geojson|<svg/);
 assert(rendered.indexOf('class="hub-primary"')<rendered.indexOf('id="hub-corridor-title"'));
 assert.equal(renderHubCorridors(rendered),rendered);
});
