// City-level reference coordinates; no new transport service is implied.
export const regionalHubs=[
 ['guiyang','贵阳','Guiyang',106.63,26.65],['huaihua','怀化','Huaihua',109.98,27.55],['zhuzhou','株洲','Zhuzhou',113.15,27.82],
 ['shanghai','上海','Shanghai',121.47,31.23],['ningbo','宁波','Ningbo',121.55,29.87],['kunming','昆明','Kunming',102.71,25.04],['nanning','南宁','Nanning',108.32,22.82],
 ['vientiane','万象','Vientiane',102.63,17.97],['luangprabang','琅勃拉邦','Luang Prabang',102.14,19.89],['bangkok','曼谷','Bangkok',100.5,13.76],['laemchabang','林查班港','Laem Chabang',100.88,13.08],['hanoi','河内','Hanoi',105.85,21.03],['haiphong','海防港','Hai Phong',106.68,20.84],['hochiminh','胡志明市','Ho Chi Minh City',106.7,10.78],['phnompenh','金边','Phnom Penh',104.92,11.56],['sihanoukville','西哈努克港','Sihanoukville',103.52,10.63],['yangon','仰光','Yangon',96.17,16.87],['kualalumpur','吉隆坡','Kuala Lumpur',101.69,3.14],['portklang','巴生港','Port Klang',101.4,3],['singapore','新加坡','Singapore',103.82,1.35],['jakarta','雅加达','Jakarta',106.85,-6.21],['surabaya','泗水','Surabaya',112.75,-7.26],['manila','马尼拉','Manila',120.98,14.6],
 ['bialapodlaska','比亚瓦-波德拉斯卡','Biała Podlaska',23.12,52.03],['siedlce','谢德尔采','Siedlce',22.27,52.17],
 ['shymkent','奇姆肯特','Shymkent',69.59,42.32],['saryagash','萨雷阿加什','Saryagash',69.17,41.46],
 ['mohan','磨憨','Mohan',101.68,21.18],['boten','磨丁','Boten',101.69,21.16],
 ['astana','阿斯塔纳','Astana',71.43,51.17],['bishkek','比什凯克','Bishkek',74.6,42.87],['dushanbe','杜尚别','Dushanbe',68.79,38.56],['samarkand','撒马尔罕','Samarkand',66.97,39.65],['vladivostok','符拉迪沃斯托克','Vladivostok',131.89,43.12],['khabarovsk','哈巴罗夫斯克','Khabarovsk',135.07,48.48]
].map(([id,label,en,lon,lat])=>({id,label,en,lon,lat,reference:true}));
export const regions=[
 {id:'all',zh:'欧亚全图',en:'Eurasia overview',bounds:[-13,137,72,-12]},
 {id:'caspian',zh:'里海周边',en:'Caspian region',bounds:[24,84,61,17]},
 {id:'europe',zh:'欧洲',en:'Europe',bounds:[-12,37,61,35]},
 {id:'central',zh:'中亚',en:'Central Asia',bounds:[46,83,56,34]},
 {id:'russia',zh:'俄罗斯',en:'Russia',bounds:[27,139,72,42]},
 {id:'china',zh:'中国',en:'China',bounds:[73,136,54,18]},
 {id:'southeast',zh:'东南亚',en:'Southeast Asia',bounds:[92,127,26,-12]},
 {id:'westasia',zh:'西亚 / 中东',en:'West Asia / Middle East',bounds:[25,64,44,12]},
 {id:'southasia',zh:'南亚',en:'South Asia',bounds:[59,91,38,5]}
];

const regionMembers={
europe:'mala warsaw hamburg duisburg paris milan budapest brest minsk prague rotterdam munich verona liege katowice vienna belgrade london gdansk constanta bialapodlaska siedlce',
russia:'moscow stpetersburg zabaikalsk chita irkutsk novosibirsk yekaterinburg naushki ulanude astrakhan makhachkala vladivostok khabarovsk',
china:'guiyang huaihua zhuzhou xian zhengzhou wuhan yiwu shenzhen alashankou khorgos suzhou nanjing chengdu manzhouli erlian xuzhou shijiazhuang jinan shenyang changchun harbin kashgar shanghai ningbo kunming nanning mohan',
central:'almaty tashkent aktau dostyk altynkol ashgabat mary atyrau beineu bereket turkmenbashi bukhara sarakhs termez kyrgyz andijan kuryk astana bishkek dushanbe samarkand shymkent saryagash',
southeast:'vientiane luangprabang bangkok laemchabang hanoi haiphong hochiminh phnompenh sihanoukville yangon kualalumpur portklang singapore jakarta surabaya manila boten',
westasia:'absheronport alyatstation akhalkalaki tatvan van kapikoy baku tehran istanbul incheh astara rasht anzali abbas tbilisi kars poti jebel riyadh jordan haifa faw baghdad mosul alat',
southasia:'mumbai torghundi mazar kharlachi karachi islamabad gwadar herat'
};
export function nodeInRegion(node,region){
 if(region==='all')return true;
 if(regionMembers[region])return regionMembers[region].split(' ').includes(node.id);
 const b=regions.find(r=>r.id===region)?.bounds;
 return !!b&&node.lon>=b[0]&&node.lon<=b[1]&&node.lat<=b[2]&&node.lat>=b[3];
}
