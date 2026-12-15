import {readRich,packRich,mailContent} from './mail-content.js';

export const defaultMailSignature='Best regards,\nBenjamin\nEurasiago | China–Europe rail freight\nbenjamin@eurasiago.com\nwww.eurasiago.com';
export function signaturePreference(saved){
 if(saved===null||saved===undefined)return {body:defaultMailSignature,enabled:true,isDefault:true};
 const body=typeof saved.body==='string'?saved.body:typeof saved.text==='string'?saved.text:'';
 return {body,enabled:saved.enabled===true,isDefault:false};
}

// A signature's logo or greeting belongs in its own line after its contact text.
export function signatureImageLayout(body){
 const nodes=readRich(body);
 if(nodes===null)return body;
 const images=[];
 const visit=list=>list.flatMap(node=>{
  if(typeof node==='string')return [node];
  if(node.tag==='img'){images.push({tag:'div',children:[node]});return [];}
  if(!node.children?.length)return [node];
  const children=visit(node.children);
  return children.length?[{...node,children}]:[];
 });
 const text=visit(nodes);
 if(!images.length)return body;
 // Drop only trailing blank breaks added by the old inline insertion.
 while(text.length&&(text.at(-1)?.tag==='br'||typeof text.at(-1)==='string'&&!text.at(-1).trim()))text.pop();
 return packRich([...text,...images]);
}

// Freeze the chosen signature into the outgoing preview without changing its source template.
export function appendSignature(body,signature){
 const text=String(signature||'').trim();if(!text)return body;
 const nodes=readRich(body),richSignature=readRich(signatureImageLayout(text));
 if(richSignature){
  try{mailContent(text);}catch{return body;}
  return packRich([...(nodes??[String(body)]),{tag:'div',children:[{tag:'br'},...richSignature]}]);
 }
 return nodes===null?String(body)+'\n\n'+text:packRich([...nodes,{tag:'div',children:[{tag:'br'},text]}]);
}
