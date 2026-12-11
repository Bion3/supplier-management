export const MAX_LOCAL_IMAGES=4;
export const MAX_IMAGE_BYTES=280*1024;
export const MAX_GIF_BYTES=1280*1024;
export const mailAssetLimit=mime=>mime==='image/gif'?MAX_GIF_BYTES:MAX_IMAGE_BYTES;
export const mailAssetExtension=mime=>mime==='image/gif'?'gif':mime==='image/png'?'png':'jpg';
export const isMailAssetId=id=>typeof id==='string'&&/^[0-9a-f]{64}$/.test(id);
export function isMailAsset(row){
 return isMailAssetId(row?.id)&&typeof row.data==='string'&&row.data.length<=Math.ceil(mailAssetLimit(row.mime)/3)*4&&row.data.length%4===0&&
  /^[A-Za-z0-9+/]+={0,2}$/.test(row.data)&&
  (row.mime==='image/png'&&row.data.startsWith('iVBORw0KGgo')||row.mime==='image/jpeg'&&row.data.startsWith('/9j/')||row.mime==='image/gif'&&/^(R0lGODdh|R0lGODlh)/.test(row.data));
}
export const mailAssetCID=id=>'image-'+id+'@eurasiago.com';
export function mailAssetQuery(ids){
 if(!ids.length||!ids.every(isMailAssetId))throw Error('邮件图片编号无效。');
 return 'freight_mail_inline_assets?select=id,mime,data&id=in.('+ids.join(',')+')';
}
