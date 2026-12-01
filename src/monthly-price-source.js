import {cloudRequest} from './cloud.js';
import {monthlyItems,monthDates} from './monthly-price-model.js';

export async function loadMonthlyPrices(month){
  const first=monthDates(month).first;
  const tasks=async()=>{const result=[];for(let offset=0;;offset+=500){
   const page=await cloudRequest('freight_monthly_price_followups?month_start=eq.'+first+'&order=item_key&limit=500&offset='+offset);
   result.push(...page);if(page.length<500)return result;
  }};
  const [rows,notes]=await Promise.all([cloudRequest('rpc/freight_monthly_price_rows',{method:'POST',body:JSON.stringify({p_month:first})}),tasks()]);
  return monthlyItems(rows,month,notes);
}
