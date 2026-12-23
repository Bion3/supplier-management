// Count nominal 09:00 China time slots. Actual dispatch also depends on global limits.
export function weekCapacity(monday,limit,now=Date.now()){
 const first=Date.parse(monday+'T09:00:00+08:00');
 const days=Array.from({length:7},(_,i)=>first+i*86400000).filter(t=>t>now);
 return {slots:days.length,capacity:days.length*limit,next:days.length?
  new Date(days[0]+8*3600000).toISOString().slice(5,10):null};
}
