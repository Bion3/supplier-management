import {renderHomeMap} from './render-home-map.mjs';
import {renderHubCorridors} from './render-hub-corridors.mjs';
import {mkdir, rm, cp, readFile, writeFile} from 'node:fs/promises';
await rm('dist', {recursive:true,force:true});
await mkdir('dist',{recursive:true});
const htmlFiles=['inquiries.html','orders.html','assistant.html','workspace.html','index.html','crm.html','customs-data.html','exhibitions.html','industry-resources.html','discovery.html','lead-map.html','knowledge.html','mail.html','inbox.html','cost.html','rates.html','rail-rates.html','fcl-rail.html','container-rental.html','trucking.html','overseas-delivery.html','hub.html','daily-dashboard.html','pickup-rates.html','pricing.html','monthly-prices.html','sales-prices.html','tracking.html','logistics-map.html'];
const authBoot='<link rel="stylesheet" href="/src/workspace-page.css"><script data-auth-boot src="/src/auth-boot.js"></script>';
htmlFiles.push('country-management.html','master-data.html','domestic-warehouses.html');
for(const file of htmlFiles){
 const html=await readFile(file,'utf8');
 const source=file==='hub.html'?renderHomeMap(renderHubCorridors(html)):html;
 await writeFile(`dist/${file}`,source.replace('</head>',authBoot+'</head>'));
}
await cp('client.html','dist/client.html');
await cp('login.html','dist/login.html');
await cp('src','dist/src',{recursive:true});
const html = await readFile('dist/index.html','utf8');
for(const asset of ['src/app.js','src/suppliers.js','src/style.css']) await readFile(`dist/${asset}`);
if(!html.includes('/src/app.js')) throw new Error('Missing application entry');
for(const file of htmlFiles){const output=await readFile(`dist/${file}`,'utf8');if(!output.includes('data-auth-boot'))throw new Error(`Missing auth bootstrap: ${file}`);}
console.log('Build successful: dist/ (static frontend, no runtime dependencies)');



