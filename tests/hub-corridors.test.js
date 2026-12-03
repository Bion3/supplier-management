import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {renderHubCorridors} from '../scripts/render-hub-corridors.mjs';
import {renderHomeMap} from '../scripts/render-home-map.mjs';
import {corridors} from '../src/logistics-corridors.js';

test('homepage has a lightweight inline map and labels the descriptions as a subset',()=>{
 const source=readFileSync(new URL('../hub.html',import.meta.url),'utf8');
 const rendered=renderHomeMap(renderHubCorridors(source));
 assert.equal((rendered.match(/data-corridor-id=/g)||[]).length,corridors.length);
 assert.equal((rendered.match(/class="hub-corridor-zh"/g)||[]).length,corridors.length);
 assert.equal((rendered.match(/class="hub-corridor-en"/g)||[]).length,corridors.length);
 assert.match(rendered,/部分通道简介/);
 assert.match(rendered,/仅展示部分线路与主要站点/);
 assert.doesNotMatch(rendered,/九条通道简介|hub-map\.js|logistics-world\.geojson/);
 assert.match(rendered,/href="\/logistics-map\.html"/);
 const svg=rendered.match(/<svg id="hub-overview-map"[\s\S]+?<\/svg>/)?.[0];
 assert(svg);
 assert.match(svg,/class="hub-map-land" d="M/);
 for(const kind of ['land','sea','road','planned'])assert.match(svg,new RegExp('hub-map-route-'+kind));
 assert.doesNotMatch(svg,/undefined|NaN|\bhref=|<script/);
 assert(Buffer.byteLength(svg)<36*1024);
 assert.equal(renderHomeMap(rendered),rendered);
 assert.equal(renderHubCorridors(rendered),rendered);
});
