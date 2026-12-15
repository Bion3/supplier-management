import {packRich,editorHTML,safeStyle,safeURL,escapeHTML} from './mail-content.js';
import {MAX_LOCAL_IMAGES} from './mail-asset-model.js';
import {hydrateLocalMailImages,saveLocalMailImage} from './mail-local-images.js';
export function createMailEditor(root,toolbar,onError,{signaturePictures=false,brandLogo=null}={}){
 let range=null,busy=false,revision=0;
 const local=toolbar.querySelector('[data-action="local-image"]'), picker=toolbar.querySelector('[data-local-image-file]'), imageStatus=toolbar.parentElement.querySelector('[data-image-status]');
 const widthField=toolbar.querySelector('[data-image-width]');
 const width=()=>Number(widthField.value);
 const pictureSelect=toolbar.querySelector('[data-signature-picture]');
 const pictureControls=toolbar.querySelector('[data-signature-picture-controls]');
 const removePicture=toolbar.querySelector('[data-action="remove-image"]');
 const movePicture=toolbar.querySelector('[data-action="move-image"]');
 const pictures=()=>[...root.querySelectorAll('img')];
 function updatePictures(selected){
  if(!signaturePictures)return;
  const items=pictures();
  pictureControls.hidden=!items.length;
  pictureSelect.replaceChildren(...items.map((_,i)=>new Option('图片 '+(i+1),String(i))));
  if(!items.length)return;
  const index=items.includes(selected)?items.indexOf(selected):items.length-1;
  pictureSelect.value=String(index);
  const targetWidth=items[index].getAttribute('width');
  if([...widthField.options].some(o=>o.value===targetWidth))widthField.value=targetWidth;
 }
 if(signaturePictures){
  root.addEventListener('click',event=>{const img=event.target.closest('img');if(img)updatePictures(img);});
  pictureSelect.addEventListener('change',()=>updatePictures(pictures()[Number(pictureSelect.value)]));
  root.addEventListener('input',()=>updatePictures(pictures()[Number(pictureSelect.value)]));
  widthField.addEventListener('change',()=>{
   const img=pictures()[Number(pictureSelect.value)];
   if(img){img.setAttribute('width',String(width()));imageStatus.textContent='图片宽度已调整';}
  });
  removePicture.addEventListener('click',()=>{
   const img=pictures()[Number(pictureSelect.value)];
   if(!img)return;
   detachPicture(img);range=null;updatePictures();imageStatus.textContent='图片已移除';
  });
  movePicture.addEventListener('click',()=>{
   const img=pictures()[Number(pictureSelect.value)];
   if(!img)return;
   if(busy){onError('请等待图片处理完成。');return;}
   if(!range||!root.contains(range.startContainer)){
    onError('请先把光标放到希望插入图片的位置。');return;
   }
   const source=pictureLine(img);
   if(source?.contains(range.startContainer)||img.contains(range.startContainer)){
    onError('请把光标移到图片以外的位置，再点击「移到光标」。');return;
   }
   onError('');
   const copy=img.cloneNode(false);
   const placed=insertImage(copy.outerHTML);
   if(!placed){onError('没有移动图片，请重新选择插入位置。');return;}
   detachPicture(img);updatePictures(placed);
   imageStatus.textContent='图片已移到光标处';
  });
 }
 function pictureLine(img){
  const line=img.parentElement;
  return line!==root&&line?.tagName==='DIV'&&!line.textContent.trim()&&[...line.children].every(n=>n===img||n.tagName==='BR')?line:null;
 }
 function detachPicture(img){(pictureLine(img)||img).remove();}
 function insertImage(markup){
  if(!signaturePictures){command('insertHTML',markup+'<br>');return null;}
  if(range&&root.contains(range.commonAncestorContainer)){range=range.cloneRange();range.collapse(false);}
  const tagged=markup.replace(/^<img\b/i,'<img data-placed-signature-image');
  command('insertHTML','<div>'+tagged+'</div>');
  const image=root.querySelector('img[data-placed-signature-image]');
  if(image){image.removeAttribute('data-placed-signature-image');updatePictures(image);}
  return image;
 }
 function imageLimit(){
  if(signaturePictures?pictures().length>=MAX_LOCAL_IMAGES:root.querySelectorAll('img[data-mail-asset]').length>=MAX_LOCAL_IMAGES){
   onError(signaturePictures?'签名最多添加 4 张图片。':'每封最多插入 4 张本地图片。');return true;
  }
  return false;
 }
 async function insertLocal(file,at=range?.cloneRange()){
  if(!file)return;
  if(busy){onError('请等待当前图片处理完成。');return;}
  if(imageLimit())return;
  const pending=revision,displayWidth=width();
  busy=true;local.disabled=true;onError('');imageStatus.textContent='正在压缩并插入图片…';
  try{
   const {id,dataURL}=await saveLocalMailImage(file);
   if(pending!==revision)return;
   if(at&&root.contains(at.commonAncestorContainer))range=at;
   if(signaturePictures&&imageLimit())return;
   const placed=insertImage(`<img data-mail-asset="${id}" src="${escapeHTML(dataURL)}" alt="${signaturePictures?'签名图片':'图片'}" width="${displayWidth}" style="max-width:100%;height:auto">`);
   if(signaturePictures&&!placed)throw Error('图片未插入，请重新点选插入位置。');
   imageStatus.textContent='图片已插入';
  }catch(error){if(pending===revision){onError(error.message||'图片插入失败，请重试。');imageStatus.textContent='';}}
  finally{busy=false;local.disabled=false;}
 }
 const brandButton=toolbar.querySelector('[data-action="brand-logo"]');
 if(brandLogo&&brandButton)brandButton.addEventListener('click',()=>{
  onError('');
  if(busy){onError('请等待图片处理完成。');return;}
  const existing=pictures().find(img=>img.getAttribute('src')===brandLogo.src);
  if(existing){updatePictures(existing);imageStatus.textContent='新版标志已存在，可移到光标处';return;}
  if(!range||!root.contains(range.startContainer)){onError('请先把光标放到要插入标志的位置。');return;}
  if(imageLimit())return;
  const placed=insertImage(`<img src="${escapeHTML(brandLogo.src)}" alt="${escapeHTML(brandLogo.alt)}" width="${brandLogo.width}" style="max-width:100%;height:auto">`);
  if(placed)imageStatus.textContent='新版标志已插入，请保存签名';
  else onError('标志未插入，请重新点选插入位置。');
 });
 local.addEventListener('click',()=>picker.click());
 picker.addEventListener('change',()=>{const file=picker.files[0];picker.value='';void insertLocal(file);});

 const remember=()=>{const s=window.getSelection();if(s.rangeCount&&root.contains(s.anchorNode)&&root.contains(s.focusNode))range=s.getRangeAt(0).cloneRange();};
 document.addEventListener('selectionchange',remember);
 function restore(){root.focus();const s=window.getSelection();if(range&&root.contains(range.commonAncestorContainer)){s.removeAllRanges();s.addRange(range);}else{const r=document.createRange();r.selectNodeContents(root);r.collapse(false);s.removeAllRanges();s.addRange(r);}}
 function command(name,value=null){restore();document.execCommand(name,false,value);remember();}
 toolbar.addEventListener('mousedown',e=>{if(e.target.closest('button'))e.preventDefault();});
 toolbar.addEventListener('click',e=>{const cmd=e.target.closest('[data-command]')?.dataset.command;if(cmd)command(cmd);});
 for(const control of toolbar.querySelectorAll('[data-format]'))control.addEventListener('change',()=>{command(control.dataset.format,control.value);});
 toolbar.querySelector('[data-action="link"]').addEventListener('click',()=>{const value=prompt('请输入链接地址（https://… 或 mailto:…）');if(value===null)return;const url=safeURL(value);if(!url){onError('请输入有效的链接地址。');return;}restore();if(window.getSelection().isCollapsed)command('insertHTML',`<a href="${escapeHTML(url)}">${escapeHTML(url)}</a>`);else command('createLink',url);});
 toolbar.querySelector('[data-action="remote-image"]').addEventListener('click',()=>{onError('');if(signaturePictures&&(busy||imageLimit()))return;const value=prompt('请输入公开可访问的 HTTPS 图片链接');if(value===null)return;const url=safeURL(value,true);if(!url){onError('图片需要公开的 HTTPS 链接。');return;}const alt=prompt('图片说明（可留空）','')||'图片';const placed=insertImage(`<img src="${escapeHTML(url)}" alt="${escapeHTML(alt)}" width="${width()}" style="max-width:100%;height:auto">`);if(signaturePictures){if(placed)imageStatus.textContent='图片已插入';else onError('图片未插入，请重新点选插入位置。');}});
 root.addEventListener('paste',e=>{
  e.preventDefault();
  const file=Array.from(e.clipboardData.files).find(f=>f.type.startsWith('image/'));
  if(file){remember();void insertLocal(file);return;}
  command('insertText',e.clipboardData.getData('text/plain'));
 });
 root.addEventListener('dragover',e=>{if(e.dataTransfer.types.includes('Files'))e.preventDefault();});
 root.addEventListener('drop',e=>{
  e.preventDefault();
  const files=e.dataTransfer.files;if(!files.length)return;
  if(files.length!==1){onError('请一次拖入一张图片。');return;}
  const at=document.caretRangeFromPoint?.(e.clientX,e.clientY);
  if(at&&root.contains(at.commonAncestorContainer))range=at;
  void insertLocal(files[0]);
 });
 function serialise(parent){return [...parent.childNodes].flatMap(n=>{if(n.nodeType===3)return [n.textContent];if(n.nodeType!==1)return [];let tag=n.tagName.toLowerCase();if(['script','style','iframe','object','svg'].includes(tag))return [];const style=safeStyle(Object.fromEntries(['fontFamily','fontSize','color','backgroundColor','textAlign','fontWeight','fontStyle','textDecoration'].map(k=>[k,n.style[k]?.replace(/^['"]|['"]$/g,'')||''])));if(tag==='font'){tag='span';Object.assign(style,safeStyle({fontFamily:n.getAttribute('face')||'',color:n.getAttribute('color')||'',fontSize:({1:'10px',2:'12px',3:'16px',4:'18px',5:'24px',6:'32px',7:'36px'})[n.getAttribute('size')]||''}));}if(!['p','div','span','b','strong','i','em','u','s','br','ul','ol','li','blockquote','a','img'].includes(tag))return serialise(n);if(tag==='img')return [{tag,...(n.hasAttribute('data-mail-asset')?{asset:n.dataset.mailAsset}:{src:n.getAttribute('src')}),alt:n.getAttribute('alt'),width:Number(n.getAttribute('width'))}];return [{tag,style,...(tag==='a'?{href:n.getAttribute('href')} : {}),children:serialise(n)}];});}
 return {busy:()=>busy,get:()=>packRich(serialise(root)),set:body=>{revision++;root.innerHTML=editorHTML(body);range=null;imageStatus.textContent='';onError('');updatePictures();hydrateLocalMailImages(root);},focus:()=>{root.focus();},clear:()=>{revision++;root.replaceChildren();range=null;imageStatus.textContent='';onError('');updatePictures();}};
}
