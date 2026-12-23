// Apply density only to reviewed staff list screens; never to sign-in, the
// customer portal, editors on their own pages, or map canvases.
const pages={
 'crm.html':'crm','mail.html':'mail','index.html':'suppliers',
 'daily-dashboard.html':'daily','tracking.html':'tracking','pricing.html':'pricing',
 'inquiries.html':'inquiries','customs-data.html':'records','exhibitions.html':'records',
 'fcl-rail.html':'rates','rail-rates.html':'rates','rates.html':'rates','trucking.html':'rates',
 'pickup-rates.html':'rates','container-rental.html':'rates','overseas-delivery.html':'rates',
 'monthly-prices.html':'rates','country-management.html':'records',
 'domestic-warehouses.html':'records','master-data.html':'records','data-audit.html':'records'
};
export function addWorkspaceDensity(file,markup){
 const group=Object.hasOwn(pages,file)?pages[file]:null;
 return group?markup.replace(/<body(?=[\s>])/i,'<body data-density="'+group+'"'):markup;
}
