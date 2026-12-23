import {embedLogisticsMap} from './embed-logistics-map.mjs';
import {addWorkspaceDensity} from '../src/workspace-density.js';
import {build} from 'esbuild';
import {mkdir, rm, cp, readFile, writeFile} from 'node:fs/promises';
await rm('dist', {recursive:true,force:true});
await mkdir('dist',{recursive:true});
// Bundle the two data workspaces to shorten their initial module waterfall.
const bundles=new Map();
await mkdir('dist/src/immutable',{recursive:true});
await Promise.all(['crm','mail'].map(async page=>{
 const result=await build({
  stdin:{contents:"import './src/"+page+".js';\nimport './src/nav.js';",sourcefile:page+'.entry.js',resolveDir:process.cwd()},
  bundle:true,minify:true,format:'esm',target:'es2022',outdir:'dist/src/immutable',entryNames:page+'-[hash]',write:false
 });
 const [asset]=result.outputFiles,name=asset.path.split('/').at(-1);
 await writeFile('dist/src/immutable/'+name,asset.contents);
 bundles.set(page+'.html',name);
}));
const htmlFiles=['inquiries.html','orders.html','assistant.html','workspace.html','index.html','crm.html','customs-data.html','exhibitions.html','industry-resources.html','discovery.html','lead-map.html','knowledge.html','mail.html','inbox.html','cost.html','rates.html','rail-rates.html','fcl-rail.html','container-rental.html','trucking.html','overseas-delivery.html','hub.html','daily-dashboard.html','pickup-rates.html','pricing.html','monthly-prices.html','sales-prices.html','tracking.html','logistics-map.html'];
const brandIcon='<link rel="icon" type="image/svg+xml" href="/src/immutable/eurasiago-02a2-favicon.svg">';
const authBoot='<link rel="stylesheet" href="/src/workspace-page.css"><script data-auth-boot src="/src/auth-boot.js"></script>';
htmlFiles.push('country-management.html','master-data.html','domestic-warehouses.html','data-audit.html');
const logisticsPage=await readFile('logistics-map.html','utf8');
for(const file of htmlFiles){
 const html=file==='logistics-map.html'?logisticsPage:await readFile(file,'utf8');
 let source=file==='hub.html'?embedLogisticsMap(html,logisticsPage):html;
 const asset=bundles.get(file);
 if(asset){
  const app='<script type="module" src="/src/'+file.replace('.html','.js')+'"></script>',nav='<script type="module" src="/src/nav.js"></script>';
  if(!source.includes(app)||!source.includes(nav))throw Error('Missing CRM/mail module entries in '+file);
  source=source.replace(app,'<script type="module" src="/src/immutable/'+asset+'"></script>').replace(nav,'');
 }

 await writeFile(`dist/${file}`,addWorkspaceDensity(file,source).replace('</head>',brandIcon+authBoot+'</head>'));
}
for(const file of ['client.html','login.html']){
 const source=await readFile(file,'utf8');
 await writeFile('dist/'+file,source.replace('</head>',brandIcon+'</head>'));
}
await cp('src','dist/src',{recursive:true});
const html = await readFile('dist/index.html','utf8');
for(const asset of ['src/app.js','src/suppliers.js','src/style.css']) await readFile(`dist/${asset}`);
if(!html.includes('/src/app.js')) throw new Error('Missing application entry');
for(const file of htmlFiles){const output=await readFile(`dist/${file}`,'utf8');if(!output.includes('data-auth-boot'))throw new Error(`Missing auth bootstrap: ${file}`);}
console.log('Build successful: dist/ (static frontend, no runtime dependencies)');



