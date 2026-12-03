import {corridorEnglish} from './logistics-map-locale.js';
import {hubs, routes} from './logistics-base-network.js';
import {corridors, extraHubs} from './logistics-corridors.js';

const svg = document.getElementById('hub-route-map');
const stations = new Map([...hubs, ...extraHubs].map(station => [station.id, station]));
const coordinates = id => {
  const station = stations.get(id);
  return [station.lon, station.lat];
};
const project = ([lon, lat]) => [(lon + 13) / 149 * 1100, (65 - lat) / 55 * 610];
const path = points => points.map((point, index) => (index ? 'L' : 'M') + project(point).join(',')).join(' ');
function add(parent, name, attributes = {}) {
  const element = document.createElementNS('http://www.w3.org/2000/svg', name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
  parent.append(element);
  return element;
}

const land = add(svg, 'g', {class:'hub-map-land'});
const lines = add(svg, 'g', {class:'hub-map-lines'});
for (const route of routes) {
  add(lines, 'path', {d:path([coordinates(route.points[0]), ...(route.via || []), coordinates(route.points.at(-1))]), stroke:'#a6b7bc', 'stroke-width':1.2});
}
for (const corridor of corridors) {
  for (const segment of corridor.segments) {
    add(lines, 'path', {
      d:path(segment.nodes.map(coordinates)),
      stroke:corridor.color,
      'stroke-width':2.2,
      'stroke-dasharray':segment.kind === 'sea' ? '2 5' : segment.kind === 'planned' ? '7 5' : 'none',
    });
  }
}

const cityLabels = [
  ['duisburg','杜伊斯堡','Duisburg'], ['moscow','莫斯科','Moscow'],
  ['istanbul','伊斯坦布尔','Istanbul'], ['baku','巴库','Baku'],
  ['tehran','德黑兰','Tehran'], ['almaty','阿拉木图','Almaty'],
  ['xian','西安',"Xi’an"], ['mumbai','孟买','Mumbai'],
];
const labels = cityLabels.map(([id, zh, en]) => {
  const [x, y] = project(coordinates(id));
  add(svg, 'circle', {cx:x, cy:y, r:3, class:'hub-map-station'});
  return {element:add(svg, 'text', {x:x + 7, y:y - 7}), zh, en};
});
const summary = document.getElementById('hub-corridor-list');
const introductions = corridors.map(corridor => {
  const item = document.createElement('li');
  item.style.setProperty('--corridor-color', corridor.color);
  const name = document.createElement('strong');
  const note = document.createElement('span');
  item.append(name, note);
  summary.append(item);
  return {corridor, name, note};
});

function updateLabels() {
  const english = document.documentElement.lang === 'en';
  for (const {element, zh, en} of labels) element.textContent = english ? en : zh;
  for (const {corridor, name, note} of introductions) {
    const content = english ? corridorEnglish[corridor.id] : corridor;
    name.textContent = content.name;
    note.textContent = content.note;
  }
}
updateLabels();
new MutationObserver(updateLabels).observe(document.documentElement, {attributes:true, attributeFilter:['lang']});

fetch('/src/logistics-world.geojson')
  .then(response => {
    if (!response.ok) throw new Error('Basemap unavailable');
    return response.json();
  })
  .then(({features}) => {
    for (const {geometry} of features) {
      const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.type === 'MultiPolygon' ? geometry.coordinates : [];
      if (polygons.length) add(land, 'path', {d:polygons.flat().map(ring => path(ring) + 'Z').join(' ')});
    }
  })
  .catch(() => {
    document.getElementById('hub-map-status').textContent = '底图暂不可用';
  });
