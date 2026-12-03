const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));

function setup(dialog){
 const source=document.getElementById('hub-overview-map');
 const svg=source.cloneNode(true);
 svg.removeAttribute('id');
 svg.classList.add('hub-map-expanded');
 dialog.querySelector('.hub-map-dialog-canvas').append(svg);
 const base=source.getAttribute('viewBox').split(/\s+/).map(Number);
 let view=base.slice(),scale=1;
 const pointers=new Map();
 const zoomIn=dialog.querySelector('[data-map-zoom=in]'),zoomOut=dialog.querySelector('[data-map-zoom=out]');
 const plot=()=>{
  svg.setAttribute('viewBox',view.join(' '));
  zoomIn.disabled=scale>=5;zoomOut.disabled=scale<=1;
 };
 function coordinates([x,y]){
  const m=svg.getScreenCTM();
  return m?new DOMPoint(x,y).matrixTransform(m.inverse()):null;
 }
 function gesture(factor,from,to=from){
  const a=coordinates(from),b=coordinates(to);
  if(!a||!b)return;
  const next=clamp(scale*factor,1,5),ratio=scale/next;
  const w=base[2]/next,h=base[3]/next;
  view=[clamp(a.x-(b.x-view[0])*ratio,base[0],base[0]+base[2]-w),
        clamp(a.y-(b.y-view[1])*ratio,base[1],base[1]+base[3]-h),w,h];
  scale=next;plot();
 }
 const center=()=>{const r=svg.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2];};
 const reset=()=>{view=base.slice();scale=1;pointers.clear();plot();};
 zoomIn.onclick=()=>gesture(1.5,center());
 zoomOut.onclick=()=>gesture(1/1.5,center());
 dialog.querySelector('[data-map-zoom=reset]').onclick=reset;
 svg.addEventListener('pointerdown',event=>{
  if(event.button!==0||pointers.size>=2)return;
  svg.setPointerCapture(event.pointerId);
  pointers.set(event.pointerId,[event.clientX,event.clientY]);
 });
 const middle=(a,b)=>[(a[0]+b[0])/2,(a[1]+b[1])/2];
 const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
 svg.addEventListener('pointermove',event=>{
  const before=pointers.get(event.pointerId);
  if(!before)return;
  const next=[event.clientX,event.clientY];
  const other=[...pointers].find(([id])=>id!==event.pointerId)?.[1];
  pointers.set(event.pointerId,next);
  if(other)gesture(distance(next,other)/Math.max(1,distance(before,other)),middle(before,other),middle(next,other));
  else gesture(1,before,next);
 });
 for(const type of ['pointerup','pointercancel','lostpointercapture'])svg.addEventListener(type,event=>pointers.delete(event.pointerId));
 dialog.addEventListener('close',()=>{reset();document.getElementById('hub-map-open').focus();});
 reset();
}

export function openHomeMap(){
 const dialog=document.getElementById('hub-map-dialog');
 if(!dialog.querySelector('.hub-map-expanded'))setup(dialog);
 if(!dialog.open)dialog.showModal();
}
