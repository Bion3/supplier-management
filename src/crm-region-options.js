// Common CRM countries and cities. Other places remain searchable as free text.
export const CRM_REGIONS = [
 ['汉堡','Hamburg','汉堡市','漢堡'],['德国','Germany','Deutschland','德國'],
 ['波兰','Poland','Polska','波蘭'],['华沙','Warsaw','Warszawa','華沙'],
 ['杜伊斯堡','Duisburg','杜堡'],['马拉舍维奇','Małaszewicze','Malaszewicze','马拉舍维切','馬拉舍維奇'],
 ['格但斯克','Gdańsk','Gdansk','格但斯克市'],['罗兹','Łódź','Lodz','罗兹市','羅茲'],
 ['柏林','Berlin','柏林市'],['法兰克福','Frankfurt','法蘭克福'],
 ['鹿特丹','Rotterdam'],['安特卫普','Antwerp','Antwerpen','安特衛普'],
 ['荷兰','Netherlands','Nederland','荷蘭'],['比利时','Belgium','België','Belgique','比利時'],
 ['捷克','Czechia','Czech Republic','Česko'],['布拉格','Prague','Praha'],
 ['匈牙利','Hungary','Magyarország'],['布达佩斯','Budapest','布達佩斯'],
 ['意大利','Italy','Italia','義大利'],['米兰','Milan','Milano','米蘭'],
 ['法国','France','法國'],['巴黎','Paris'],['英国','United Kingdom','Great Britain','英國'],['伦敦','London','倫敦'],
 ['俄罗斯','Russia','Russian Federation','俄羅斯'],['莫斯科','Moscow','Moskva','Москва'],
 ['哈萨克斯坦','Kazakhstan','哈薩克斯坦'],['阿拉木图','Almaty','阿拉木圖'],
 ['伊朗','Iran'],['德黑兰','Tehran','德黑蘭'],
 ['中国','China','中国大陆','中國'],['上海','Shanghai','上海市'],['宁波','Ningbo','宁波市','寧波'],
 ['浙江','Zhejiang','浙江省'],['广东','Guangdong','广东省','廣東'],['深圳','Shenzhen','深圳市'],
 ['武汉','Wuhan','武汉市','武漢'],['西安','Xi’an',"Xi'an",'Xian','西安市'],
 ['郑州','Zhengzhou','郑州市','鄭州'],['重庆','Chongqing','重庆市','重慶'],
 ['成都','Chengdu','成都市'],['义乌','Yiwu','义乌市','義烏']
];
export const crmRegionLabel = ([zh,en]) => en ? zh+' / '+en : zh;
export function mountCrmRegionOptions(list,regions=CRM_REGIONS){
 list.replaceChildren(...regions.map(region=>{
  const item=list.ownerDocument.createElement('option');
  item.value=crmRegionLabel(region);
  return item;
 }));
}
