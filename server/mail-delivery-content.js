import {mailAssetIds,mailContent} from '../src/mail-content.js';
import {isMailAsset,mailAssetCID,mailAssetLimit,mailAssetExtension} from '../src/mail-asset-model.js';
import {inspectMailGif} from '../src/mail-gif.js';

export async function deliveryContent(body,loadAssets){
 const ids=mailAssetIds(body),content=mailContent(body,{forDelivery:true});
 if(!ids.length)return content;
 const rows=await loadAssets(ids),assets=new Map((Array.isArray(rows)?rows:[]).map(r=>[r.id,r]));
 let gifs=0;
 const attachments=ids.map(id=>{
  const row=assets.get(id);
  if(!isMailAsset(row))throw Error('正文图片不存在或无法读取，请重新插入图片。');
  const buffer=Buffer.from(row.data,'base64');
  if(!buffer.length||buffer.length>mailAssetLimit(row.mime))throw Error('正文图片大小无效。');
  if(row.mime==='image/gif'){
   if(++gifs>1)throw Error('每封最多插入一张 GIF。');
   inspectMailGif(buffer);
  }
  return {
   filename:'inline-'+id.slice(0,12)+'.'+mailAssetExtension(row.mime),
   cid:mailAssetCID(id),contentType:row.mime,contentDisposition:'inline',content:buffer
  };
 });
 return {...content,attachments};
}
