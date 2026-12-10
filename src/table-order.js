const collator=new Intl.Collator('zh-CN',{numeric:true});
export function compareTableValue(a,b,direction){
 if(a==null||a==='')return b==null||b===''?0:1;
 if(b==null||b==='')return -1;
 return (direction==='descending'?-1:1)*(typeof a==='number'&&typeof b==='number'?a-b:collator.compare(a,b));
}

export function orderTableRows(rows, getValue, direction){
 return rows.map((row,index)=>({row,index,value:getValue(row)}))
  .sort((a,b)=>compareTableValue(a.value,b.value,direction)||a.index-b.index)
  .map(entry=>entry.row);
}
export function installTableOrder(table,keys,onChange,{defaultKey,defaultDirection='ascending'}={}){
 let key=defaultKey,direction=defaultDirection;
 const cells=[...table.tHead.rows[0].cells];
 for(const cell of cells){
  const next=cell.dataset.tableSort;
  if(!Object.hasOwn(keys,next))continue;
  const button=document.createElement('button'), hint=document.createElement('span');
  button.type='button';button.className='table-order-button';
  hint.setAttribute('aria-hidden','true');
  hint.dataset.orderArrow='';
  button.append(cell.textContent.trim()+' ',hint);cell.replaceChildren(button);
  button.onclick=()=>{
   direction=key===next&&direction==='ascending'?'descending':'ascending';
   key=next;paint();onChange();
  };
 }
 function paint(){
  for(const cell of cells){
   const hint=cell.querySelector('[data-order-arrow]');
   if(!hint)continue;
   const active=cell.dataset.tableSort===key;
   if(active)cell.setAttribute('aria-sort',direction);
   else cell.removeAttribute('aria-sort');
   hint.textContent=active?(direction==='ascending'?'↑':'↓'):'↕';
  }
 }
 paint();
 return rows=>key?orderTableRows(rows,keys[key],direction):rows;
}
