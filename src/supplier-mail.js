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
