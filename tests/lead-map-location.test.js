import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {standardMapPoint,mapCountryAt,nearestMapCities,createMapPlaceLookup,mapTaskLocationMatches} from '../src/lead-map-location.js';
const read=async path=>JSON.parse(await readFile(new URL('..'+path,import.meta.url),'utf8'));
const world=await read('/src/logistics-world.geojson');

test('clicking Łódź yields Poland, Łódź and its voivodeship from actual bundled data',async()=>{
 const requests=[];
 const lookup=createMapPlaceLookup(async url=>{requests.push(url);return read(url);});
 const {country,nearby}=await lookup(51.7592,19.4560);
 assert.equal(country.iso2,'PL');
 assert.equal(country.canonical_name,'Poland');
 assert.equal(nearby[0].city,'Łódź');
 assert.match(nearby[0].region,/Łódź/i);
 await lookup(52.23,21.01);
 assert.equal(requests.length,2);
 assert.match(requests[1],/places-mr-/);
});
test('repeated map world wraps safely; open sea never borrows a country or city',async()=>{
 assert.equal(mapCountryAt(world,53.5511,369.9937)?.iso2,'DE');
 assert.equal(mapCountryAt(world,0,-30),null);
 assert.equal(standardMapPoint(Infinity,20),null);
 assert.deepEqual(await createMapPlaceLookup(read)(0,-30),{country:null,nearby:[]});
});
test('candidate city lookup stays inside detected country and never chooses a distant city',()=>{
 const index={PL:[['Closest in Poland',52,22,1000,'Region'],['Far in Poland',54,22,100000,'Region']],DE:[['Across border',52,21.999,100,'Region']]};
 assert.deepEqual(nearestMapCities(index,'PL',52,21.999).map(x=>x.city),['Closest in Poland']);
 assert.deepEqual(nearestMapCities(index,'PL',59,22),[]);
});
test('failed asset fetch can retry; simultaneous lookups only fetch common geography once',async()=>{
 let calls=0;
 const lookup=createMapPlaceLookup(async url=>{if(++calls===1)throw Error('fixture network');return read(url);});
 await assert.rejects(lookup(51.76,19.46),/fixture network/);
 const [a,b]=await Promise.all([lookup(51.76,19.46),lookup(52.23,21.01)]);
 assert.equal(a.country.iso2,'PL');assert.equal(b.country.iso2,'PL');assert.equal(calls,3);
});
test('reuses existing job city spelling only within the same country',()=>{
 assert.equal(mapTaskLocationMatches({country:'Poland',city:'lodz'},{country:'波兰',name:'Łódź'}),true);
 assert.equal(mapTaskLocationMatches({country:'Poland',city:'Warsaw'},{country:'Poland',name:'Warszawa'}),true);
 assert.equal(mapTaskLocationMatches({country:'Germany',city:'Lodz'},{country:'Poland',name:'Łódź'}),false);
});

test('map click fills location without opening a collection job or requesting manual country text',async()=>{
 const html=await readFile(new URL('../lead-map.html',import.meta.url),'utf8');
 const js=await readFile(new URL('../src/lead-map.js',import.meta.url),'utf8');
 assert.match(html,/<output id="map-custom-country"/);
 assert.match(html,/<select id="map-custom-city"/);
 assert.doesNotMatch(html,/<input id="map-custom-(country|city)"/);
 const click=js.slice(js.indexOf('async function chooseMapPoint'),js.indexOf("citySelect.addEventListener"));
 assert.match(click,/center=point/);
 assert.match(click,/request!==locationRequest/);
 assert.match(click,/searchRegion\(\)/);
 assert.doesNotMatch(click,/submitRegionCollection|lead_map_search_jobs|start-map-job/);
});
