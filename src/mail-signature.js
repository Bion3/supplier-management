import {readRich,packRich,mailContent} from './mail-content.js';

const previousDefault='Best regards,\nBenjamin\nEurasiago | China–Europe rail freight\nbenjamin@eurasiago.com\nwww.eurasiago.com';
export const signatureLogo={tag:'img',src:'https://crm.eurasiago.com/src/immutable/eurasiago-02a2-mail.png',alt:'Eurasiago',width:160};
export const defaultMailSignature=packRich([
 'Best regards,\nBenjamin',
 {tag:'div',children:[signatureLogo]},
 'Eurasiago | China–Europe rail freight\nbenjamin@eurasiago.com\nwww.eurasiago.com',
]);
export function signaturePreference(saved){
 if(saved===null||saved===undefined)return {body:defaultMailSignature,enabled:true,isDefault:true};
 const body=typeof saved.body==='string'?saved.body:typeof saved.text==='string'?saved.text:'';
 const enabled=saved.enabled===true;
 // Upgrade the unchanged legacy preset; never overwrite a customized or disabled signature.
 if(enabled){
  const nodes=readRich(body);
  const plain=nodes?.every(n=>typeof n==='string'||n.tag==='br')?nodes.map(n=>typeof n==='string'?n:'\n').join(''):body;
  if(plain===previousDefault)return {body:defaultMailSignature,enabled,isDefault:true};
 }
 return {body,enabled,isDefault:false};
}

// Freeze the chosen signature into the outgoing preview without changing its source template.
export function appendSignature(body,signature){
 const text=String(signature||'').trim();if(!text)return body;
 const nodes=readRich(body),richSignature=readRich(text);
 if(richSignature){
  try{mailContent(text);}catch{return body;}
  return packRich([...(nodes??[String(body)]),{tag:'div',children:[{tag:'br'},...richSignature]}]);
 }
 return nodes===null?String(body)+'\n\n'+text:packRich([...nodes,{tag:'div',children:[{tag:'br'},text]}]);
}

// Promotional outreach defaults to the chosen signature's actual text, not
// externally hosted graphics or inline images. The stored signature is unchanged.
export function outreachSignature(signature){
 const nodes=readRich(signature);
 if(nodes===null)return signature;
 const strip=list=>list.flatMap(n=>typeof n==='string'?[n]:n.tag==='img'?[]:[{...n,children:strip(n.children||[])}]);
 const cleaned=strip(nodes);
 try{return mailContent(packRich(cleaned)).text;}catch{return '';}
}
