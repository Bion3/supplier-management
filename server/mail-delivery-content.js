import {mailAssetIds,mailContent} from '../src/mail-content.js';
import {isMailAsset,mailAssetCID,MAX_IMAGE_BYTES} from '../src/mail-asset-model.js';

export async function deliveryContent(body,loadAssets){
 const ids=mailAssetIds(body),content=mailContent(body,{forDelivery:true});
 if(!ids.length)return content;
 const rows=await loadAssets(ids),assets=new Map((Array.isArray(rows)?rows:[]).map(r=>[r.id,r]));
 const attachments=ids.map(id=>{
  const row=assets.get(id);
  if(!isMailAsset(row))throw Error('正文图片不存在或无法读取，请重新插入图片。');
  const buffer=Buffer.from(row.data,'base64');
  if(!buffer.length||buffer.length>MAX_IMAGE_BYTES)throw Error('正文图片大小无效。');
  return {
   filename:'inline-'+id.slice(0,12)+(row.mime==='image/png'?'.png':'.jpg'),
   cid:mailAssetCID(id),contentType:row.mime,contentDisposition:'inline',content:buffer
  };
 });
 return {...content,attachments};
}
