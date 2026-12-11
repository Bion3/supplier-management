import {cloudRequest,currentUser} from './cloud.js';
import {isMailAsset,isMailAssetId,mailAssetQuery,MAX_IMAGE_BYTES,MAX_GIF_BYTES} from './mail-asset-model.js';
import {inspectMailGif} from './mail-gif.js';

const active=new Map();
const inputLimit=12*1024*1024;
const allowed=new Set(['image/png','image/jpeg','image/webp','image/gif']);
const asDataURL=blob=>new Promise((resolve,reject)=>{
 const reader=new FileReader();
 reader.onload=()=>resolve(String(reader.result));reader.onerror=reject;
 reader.readAsDataURL(blob);
});
const encode=(canvas,type,quality)=>new Promise(resolve=>canvas.toBlob(resolve,type,quality));

async function compactImage(file){
 if(!file||!allowed.has(file.type)||!file.size)throw Error('请选择 JPG、PNG、WebP 或 GIF 图片。');
 if(file.type==='image/gif'){
  if(file.size>MAX_GIF_BYTES)throw Error('GIF 不能超过 1.25 MiB，请先优化动图。');
  inspectMailGif(new Uint8Array(await file.arrayBuffer()));
  return file; // Preserve original frames, delays and loop count without Canvas.
 }
 if(file.size>inputLimit)throw Error('原图不能超过 12 MB。');
 // Accept only supported raster signatures even if the file was renamed.
 const bytes=new Uint8Array(await file.slice(0,12).arrayBuffer());
 const ascii=(start,end)=>String.fromCharCode(...bytes.slice(start,end));
 if(!(file.type==='image/jpeg'&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255||
      file.type==='image/png'&&[137,80,78,71,13,10,26,10].every((b,i)=>bytes[i]===b)||
      file.type==='image/webp'&&ascii(0,4)==='RIFF'&&ascii(8,12)==='WEBP'))throw Error('文件不是有效的 JPG、PNG 或 WebP 图片。');
 let bitmap;
 try{bitmap=await createImageBitmap(file);}catch{throw Error('无法读取这张图片，请重新导出后再试。');}
 try{
  if(!bitmap.width||!bitmap.height||bitmap.width*bitmap.height>48000000)throw Error('图片尺寸过大，请缩小后再插入。');
  for(const edge of [1440,1100,820,640]){
   const scale=Math.min(1,edge/Math.max(bitmap.width,bitmap.height)),canvas=document.createElement('canvas');
   canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
   const context=canvas.getContext('2d');
   context.drawImage(bitmap,0,0,canvas.width,canvas.height);
   if(file.type==='image/png'){
    const png=await encode(canvas,'image/png');
    if(png?.size&&png.size<=MAX_IMAGE_BYTES)return png;
   }
   context.globalCompositeOperation='destination-over';
   context.fillStyle='#ffffff';context.fillRect(0,0,canvas.width,canvas.height);
   for(const quality of [.86,.74,.62]){
    const jpeg=await encode(canvas,'image/jpeg',quality);
    if(jpeg?.size&&jpeg.size<=MAX_IMAGE_BYTES)return jpeg;
   }
  }
  throw Error('无法把图片缩小到 280 KB，请换一张。');
 }finally{bitmap.close();}
}
export function clearLocalImageCache(){active.clear();}
export async function saveLocalMailImage(file){
 const user=currentUser()?.id;
 if(!user)throw Error('请先登录再插入本地图片。');
 const image=await compactImage(file);
 const buffer=await image.arrayBuffer();
 const id=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',buffer)),b=>b.toString(16).padStart(2,'0')).join('');
 const dataURL=await asDataURL(image),data=dataURL.slice(dataURL.indexOf(',')+1);
 if(!isMailAsset({id,mime:image.type,data}))throw Error('图片处理失败，请换一张。');
 if(user!==currentUser()?.id)throw Error('账号已切换，请重新选择图片。');
 await cloudRequest('freight_mail_inline_assets?on_conflict=id',{method:'POST',headers:{Prefer:'resolution=ignore-duplicates,return=minimal'},body:JSON.stringify({id,mime:image.type,data})});
 if(user!==currentUser()?.id)throw Error('账号已切换，请重新选择图片。');
 remember(user+':'+id,Promise.resolve(dataURL));
 return {id,dataURL};
}
function remember(key,value){
 if(active.size>=48)active.delete(active.keys().next().value);
 active.set(key,value);
}
function loadInlineImage(id){
 const user=currentUser()?.id;
 if(!user||!isMailAssetId(id))return Promise.reject(Error('图片不可访问。'));
 const key=user+':'+id;
 if(!active.has(key)){
  const promise=cloudRequest(mailAssetQuery([id])).then(rows=>{
   const value=rows.find(r=>r.id===id);
   if(user!==currentUser()?.id||!isMailAsset(value))throw Error('图片不可访问。');
   return 'data:'+value.mime+';base64,'+value.data;
  }).catch(error=>{if(active.get(key)===promise)active.delete(key);throw error;});
  remember(key,promise);
 }
 return active.get(key);
}
export function hydrateLocalMailImages(parent,{lazy=false}={}){
 const hydrate=()=>Promise.all(Array.from(parent.querySelectorAll('img[data-mail-asset]'),async img=>{
  if(img.getAttribute('src'))return;
  try{
   const src=await loadInlineImage(img.dataset.mailAsset);
   if(parent.contains(img))img.src=src;
  }catch{if(parent.contains(img))img.title='本地图片暂时无法加载';}
 }));
 if(lazy){parent.addEventListener('toggle',()=>{if(parent.open)void hydrate();});if(parent.open)void hydrate();}
 else void hydrate();
}
