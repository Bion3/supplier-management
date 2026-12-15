import {readRich,packRich,mailContent} from './mail-content.js';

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
