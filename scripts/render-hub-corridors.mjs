import {corridors} from '../src/logistics-corridors.js';
import {corridorEnglish} from '../src/logistics-map-locale.js';

const placeholder='<!-- hub:corridor-list -->';
const html=value=>String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');

export function renderHubCorridors(source){
 if(!source.includes(placeholder))return source;
 if(corridors.length!==9)throw Error('Expected exactly nine homepage corridors.');
 return source.replace(placeholder,corridors.map(corridor=>{
  const en=corridorEnglish[corridor.id];
  if(!en?.name||!en?.note||!corridor.name||!corridor.note||!/^#[a-f0-9]{6}$/i.test(corridor.color))throw Error('Incomplete overview for corridor '+corridor.id);
  return '<li data-corridor-id="'+html(corridor.id)+'" style="--corridor-color:'+corridor.color+'" data-no-translate>'+
   '<div class="hub-corridor-zh" lang="zh-CN"><strong>'+html(corridor.name)+'</strong><span>'+html(corridor.note)+'</span></div>'+
   '<div class="hub-corridor-en" lang="en"><strong>'+html(en.name)+'</strong><span>'+html(en.note)+'</span></div></li>';
 }).join('\n'));
}
