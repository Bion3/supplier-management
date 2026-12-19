import {validEmail,validateMail,personalise} from './mail-model.js';
import {personaliseBody} from './mail-content.js';
import {appendSignature} from './mail-signature.js';

export const supplierPurposes=['供应商询价','供应商订舱与操作','供应商对账','供应商合作'];
export const isSupplierPurpose=purpose=>supplierPurposes.includes(purpose);
export const supplierIdValid=id=>/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id||'');
export const supplierMailURL=id=>supplierIdValid(id)?'/mail.html?supplier='+encodeURIComponent(id):null;
export const supplierMailColumns='id,company_name,contact_name,country,email,status';
export function supplierMailReason(supplier,email=supplier?.email){
 if(!supplier)return '供应商不存在或无法读取。';
 if(!['active','pending'].includes(supplier.status))return '该供应商已暂停合作或被列入黑名单。';
 const address=String(email||'').trim().toLowerCase();
 if(!validEmail(address))return '供应商档案没有有效的邮箱。';
 if(address!==String(supplier.email||'').trim().toLowerCase())return '供应商邮箱已更改，请从供应商资源重新写信。';
 return '';
}
export function validateSupplierMail(subject,body){
 if(/【填写：[^】]+】|\[Fill in:[^\]]+\]/i.test([subject,body].join('\n')))throw Error('请先填写模板中标出的业务信息。');
 return validateMail(subject,body);
}
export function buildSupplierMessage(supplier,purpose,subject,body,signature,language){
 if(!isSupplierPurpose(purpose))throw Error('请选择供应商邮件用途。');
 const reason=supplierMailReason(supplier);
 if(reason)throw Error(reason);
 const contact={name:supplier.contact_name||(language==='zh'?'贵司团队':'team')};
 const base=validateSupplierMail(personalise(subject,supplier,contact),personaliseBody(body,supplier,contact));
 return {supplier_id:supplier.id,recipient:supplier.email.trim().toLowerCase(),purpose,...validateSupplierMail(base.subject,appendSignature(base.body,personaliseBody(signature,supplier,contact)))};
}

export const supplierBatchLimit=30;
export const supplierScopeKey=key=>supplierIdValid(key)?'supplier-inline-mail:'+key:null;
export function parseSupplierIds(ids){
 if(!Array.isArray(ids)||!ids.length||ids.some(id=>!supplierIdValid(id)))throw Error('请重新选择供应商。');
 const distinct=[...new Set(ids.map(id=>id.toLowerCase()))];
 if(distinct.length>supplierBatchLimit)throw Error('供应商邮件每批最多 '+supplierBatchLimit+' 家。');
 return distinct;
}
export function readSupplierScope(key,storage,userId,now=Date.now()){
 if(!supplierScopeKey(key)||!userId)return null;
 try{
  const scope=JSON.parse(storage.getItem(supplierScopeKey(key))||'null');
  if(!scope||scope.userId!==userId||!Number.isFinite(scope.createdAt)||scope.createdAt>now||now-scope.createdAt>30*60000)return null;
  return parseSupplierIds(scope.ids);
 }catch{return null;}
}
export function planSupplierRecipients(ids,rows,previous=null){
 const scope=parseSupplierIds(ids),byId=new Map();
 for(const row of rows){
  if(!scope.includes(row?.id)||byId.has(row.id)||typeof row.reason!=='string')throw Error('收件人核对结果不完整。');
  byId.set(row.id,row);
 }
 const ready=[],skipped=[],seen=new Set();
 for(const id of scope){
  const row=byId.get(id),last=previous?.get(id),address=String(row?.email||'').trim().toLowerCase();
  const reason=supplierMailReason(row)||row?.reason||(last===undefined&&previous?'此供应商不在本次已核对范围。':'')||
   (last!==undefined&&last!==address?'邮箱已变更，请返回列表重新选择。':'')||(seen.has(address)?'与本批其他供应商邮箱相同。':'');
  if(reason){skipped.push({id,name:row?.company_name||'无法读取的供应商',reason});continue;}
  ready.push(row);seen.add(address);
 }
 return {ready,skipped};
}
export async function loadSupplierScope(ids,request){
 const scope=parseSupplierIds(ids);
 const rows=await request('rpc/freight_supplier_mail_scope',{method:'POST',body:JSON.stringify({p_ids:scope})});
 if(!Array.isArray(rows))throw Error('供应商邮箱核对失败，请重试。');
 return rows;
}
