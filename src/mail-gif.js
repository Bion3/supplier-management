// Inspect the bounded GIF container without decoding LZW or flattening frames.
export function inspectMailGif(bytes){
 const bad=()=>{throw Error('GIF 文件不完整、格式无效或动画尺寸过大。');};
 if(bytes.length<14||!['GIF87a','GIF89a'].includes(String.fromCharCode(...bytes.subarray(0,6))))bad();
 const u16=i=>bytes[i]+(bytes[i+1]<<8);
 const width=u16(6),height=u16(8);
 if(!width||!height||width>1600||height>1600||width*height>1440000)bad();
 const colorBytes=packed=>packed&128?3*(2**((packed&7)+1)):0;
 let offset=13+colorBytes(bytes[10]),frames=0;
 function blocks(){
  let total=0;
  while(offset<bytes.length){
   const size=bytes[offset++];
   if(!size)return total;
   offset+=size;total+=size;
   if(offset>bytes.length)bad();
  }
  bad();
 }
 while(offset<bytes.length){
  const marker=bytes[offset++];
  if(marker===0x3b){
   if(!frames||offset!==bytes.length)bad();
   return {width,height,frames};
  }
  if(marker===0x21){if(offset>=bytes.length)bad();offset++;blocks();continue;}
  if(marker!==0x2c||offset+9>bytes.length)bad();
  const x=u16(offset),y=u16(offset+2),w=u16(offset+4),h=u16(offset+6),packed=bytes[offset+8];
  if(!w||!h||x+w>width||y+h>height||++frames>120||frames*width*height>48000000)bad();
  offset+=9+colorBytes(packed);
  const minCode=bytes[offset++];
  if(!(minCode>=2&&minCode<=8)||!blocks())bad();
 }
 bad();
}
