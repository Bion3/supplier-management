export function embedLogisticsMap(home, logisticsPage) {
 const marker='<!-- hub:logistics-map -->';
 if(!home.includes(marker))return home;
 const map=logisticsPage.match(/<main class="corridor-page" data-no-translate>([\s\S]*?)<\/main>/);
 if(!map)throw new Error('Missing logistics map markup');
 return home.replace(marker,()=>'<section class="corridor-page" data-no-translate>'+map[1]+'</section>');
}
