export const MAX_LOCAL_IMAGES=4;
export const MAX_IMAGE_BYTES=280*1024;
export const MAX_IMAGE_BASE64=Math.ceil(MAX_IMAGE_BYTES/3)*4;
export const isMailAssetId=id=>typeof id==='string'&&/^[0-9a-f]{64}$/.test(id);
export function isMailAsset(row){
 return isMailAssetId(row?.id)&&typeof row.data==='string'&&row.data.length<=MAX_IMAGE_BASE64&&row.data.length%4===0&&
  /^[A-Za-z0-9+/]+={0,2}$/.test(row.data)&&
  (row.mime==='image/png'&&row.data.startsWith('iVBORw0KGgo')||row.mime==='image/jpeg'&&row.data.startsWith('/9j/'));
}
export const mailAssetCID=id=>'image-'+id+'@eurasiago.com';
export function mailAssetQuery(ids){
 if(!ids.length||!ids.every(isMailAssetId))throw Error('邮件图片编号无效。');
 return 'freight_mail_inline_assets?select=id,mime,data&id=in.('+ids.join(',')+')';
}
