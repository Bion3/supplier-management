import {routes as networkLinks} from './logistics-base-network.js';

export const extraHubs = [
  {id:'absheronport',label:'阿布歇隆物流港',en:'Absheron Port',lon:49.75416,lat:40.32385,aliases:['Abşeron','Lokbatan']},
  {id:'alyatstation',label:'阿拉特站',en:'Alyat Station',lon:49.40764,lat:39.97679,aliases:['Alat Station','Ələt']},
  {id:'akhalkalaki',label:'阿哈尔卡拉基',en:'Akhalkalaki',lon:43.56,lat:41.33},
  {id:'tatvan',label:'塔特万',en:'Tatvan',lon:42.2972,lat:38.5135},
  {id:'van',label:'凡城',en:'Van',lon:43.3085,lat:38.517,aliases:['凡湖','Lake Van']},
  {id:'kapikoy',label:'卡珀柯伊口岸',en:'Kapıköy',lon:44.29524,lat:38.51010,aliases:['卡皮柯伊','Kapikoy']},
  {
    "id": "astrakhan",
    "label": "阿斯特拉罕",
    "lon": 48.04,
    "lat": 46.35
  },
  {
    "id": "atyrau",
    "label": "阿特劳",
    "lon": 51.92,
    "lat": 47.1
  },
  {
    "id": "beineu",
    "label": "别伊涅乌",
    "lon": 55.2,
    "lat": 45.32
  },
  {
    "id": "bereket",
    "label": "别列克特",
    "lon": 55.51,
    "lat": 39.24
  },
  {
    "id": "incheh",
    "label": "因切布伦／阿基亚拉（埃特雷克）",
    "lon": 54.46,
    "lat": 37.23
  },
  {
    "id": "makhachkala",
    "label": "马哈奇卡拉",
    "lon": 47.5,
    "lat": 42.98
  },
  {
    "id": "astara",
    "label": "阿斯塔拉",
    "lon": 48.87,
    "lat": 38.43
  },
  {
    "id": "rasht",
    "label": "拉什特",
    "lon": 49.58,
    "lat": 37.28
  },
  {
    "id": "anzali",
    "label": "安扎利",
    "lon": 49.46,
    "lat": 37.47
  },
  {
    "id": "abbas",
    "label": "阿巴斯港",
    "lon": 56.27,
    "lat": 27.18
  },
  {
    "id": "mumbai",
    "label": "孟买",
    "lon": 72.88,
    "lat": 19.08
  },
  {
    "id": "tbilisi",
    "label": "第比利斯",
    "lon": 44.8,
    "lat": 41.72
  },
  {
    "id": "kars",
    "label": "卡尔斯",
    "lon": 43.1,
    "lat": 40.6
  },
  {
    "id": "poti",
    "label": "波季港",
    "lon": 41.67,
    "lat": 42.15
  },
  {
    "id": "constanta",
    "label": "康斯坦察／欧洲",
    "lon": 28.65,
    "lat": 44.18
  },
  {
    "id": "turkmenbashi",
    "label": "土库曼巴希",
    "lon": 52.96,
    "lat": 40.02
  },
  {
    "id": "bukhara",
    "label": "布哈拉",
    "lon": 64.42,
    "lat": 39.77
  },
  {
    "id": "sarakhs",
    "label": "萨拉赫斯",
    "lon": 61.16,
    "lat": 36.54
  },
  {
    "id": "torghundi",
    "label": "托尔洪迪",
    "lon": 62.28,
    "lat": 35.25
  },
  {
    "id": "termez",
    "label": "铁尔梅兹",
    "lon": 67.28,
    "lat": 37.22
  },
  {
    "id": "mazar",
    "label": "马扎里沙里夫",
    "lon": 67.11,
    "lat": 36.71
  },
  {
    "id": "kharlachi",
    "label": "哈尔拉奇",
    "lon": 69.91,
    "lat": 33.8
  },
  {
    "id": "karachi",
    "label": "卡拉奇港",
    "lon": 67.01,
    "lat": 24.86
  },
  {
    "id": "kashgar",
    "label": "喀什",
    "lon": 75.99,
    "lat": 39.47
  },
  {
    "id": "islamabad",
    "label": "伊斯兰堡",
    "lon": 73.05,
    "lat": 33.69
  },
  {
    "id": "gwadar",
    "label": "瓜达尔港",
    "lon": 62.32,
    "lat": 25.13
  },
  {
    "id": "jebel",
    "label": "杰贝阿里港",
    "lon": 55.06,
    "lat": 24.99
  },
  {
    "id": "riyadh",
    "label": "利雅得",
    "lon": 46.68,
    "lat": 24.71
  },
  {
    "id": "jordan",
    "label": "约旦（安曼）",
    "lon": 35.93,
    "lat": 31.95
  },
  {
    "id": "haifa",
    "label": "海法港",
    "lon": 34.99,
    "lat": 32.79
  },
  {
    "id": "faw",
    "label": "法奥港",
    "lon": 48.47,
    "lat": 29.98
  },
  {
    "id": "baghdad",
    "label": "巴格达",
    "lon": 44.37,
    "lat": 33.32
  },
  {
    "id": "mosul",
    "label": "摩苏尔",
    "lon": 43.13,
    "lat": 36.34
  },
  {
    "id": "kyrgyz",
    "label": "吉尔吉斯斯坦",
    "lon": 73,
    "lat": 40.8
  },
  {
    "id": "andijan",
    "label": "安集延",
    "lon": 72.34,
    "lat": 40.78
  },
  {
    "id": "kuryk",
    "label": "库雷克港",
    "lon": 51.75,
    "lat": 43.27,
    "source": "https://portkuryk.kz/en/port/tarihy"
  },
  {
    "id": "alat",
    "label": "阿拉特港",
    "lon": 49.5,
    "lat": 40.0,
    "source": "https://repository.tudelft.nl/file/File_c478f21b-9819-45f2-a63c-b0adf9775505"
  },
  {
    "id": "herat",
    "label": "赫拉特方向",
    "lon": 62.2,
    "lat": 34.35
  }
];
const featuredCorridors = [
  {
    "id": 1,
    "name": "中欧班列中间走廊",
    "en": "TITR",
    "color": "#2466a1",
    "status": "已有多式联运",
    "note": "中国—哈萨克斯坦—里海—阿塞拜疆—格鲁吉亚—欧洲；经土耳其或黑海港口。",
    "segments": [
      {
        "nodes": [
          "xian",
          "khorgos",
          "almaty",
          "aktau"
        ],
        "kind": "land"
      },
      {
        "nodes": [
          "aktau",
          "baku"
        ],
        "kind": "sea"
      },
      {
        "nodes": [
          "baku",
          "tbilisi",
          "akhalkalaki",
          "kars",
          "istanbul"
        ],
        "kind": "land"
      },
      {
        "nodes": [
          "tbilisi",
          "poti"
        ],
        "kind": "land"
      },
      {
        "nodes": [
          "poti",
          "constanta"
        ],
        "kind": "sea"
      },
      {
        "nodes": [
          "almaty",
          "kuryk"
        ],
        "kind": "land"
      },
      {
        "nodes": [
          "kuryk",
          "alat"
        ],
        "kind": "sea"
      },
      {
        "nodes": [
          "alat",
          "baku"
        ],
        "kind": "land"
      },
      {
        "nodes": [
          "xian",
          "alashankou",
          "almaty"
        ],
        "kind": "land"
      }
    ]
  },
  {
    "id": 2,
    "name": "国际南北运输走廊",
    "en": "INSTC",
    "color": "#a93653",
    "status": "已有运输／铁路缺口",
    "note": "西岸阿斯塔拉—拉什特铁路尚有缺口，可经公路衔接；东岸及跨里海为不同分支。",
    "segments": [
      {
        "nodes": [
          "stpetersburg",
          "moscow"
        ],
        "kind": "land"
      },
      {
        "nodes": [
          "moscow",
          "astrakhan",
          "makhachkala",
          "baku",
          "alyatstation",
          "astara"
        ],
        "kind": "land"
      },
      {
        "nodes": [
          "astara",
          "rasht"
        ],
        "kind": "planned"
      },
      {
        "nodes": [
          "rasht",
          "tehran",
          "abbas"
        ],
        "kind": "land"
      },
      {
        "nodes": [
          "abbas",
          "mumbai"
        ],
        "kind": "sea"
      },
      {
        "nodes": [
          "astrakhan",
          "atyrau",
          "beineu",
          "bereket",
          "incheh",
          "tehran"
        ],
        "kind": "land"
      },
      {
        "nodes": [
          "astrakhan",
          "anzali"
        ],
        "kind": "sea"
      },
      {
        "nodes": [
          "anzali",
          "rasht"
        ],
        "kind": "land"
      }
    ]
  },
  {
    "id": 3,
    "name": "中国—中亚—伊朗铁路通道",
    "en": "China–Central Asia–Iran",
    "color": "#b8561a",
    "status": "已有运输",
    "note": "经哈萨克斯坦、乌兹别克斯坦／土库曼斯坦，萨拉赫斯或因切布伦入境伊朗。",
    "segments": [
      {
        "nodes": [
          "xian",
          "khorgos",
          "almaty",
          "shymkent",
          "saryagash",
          "tashkent",
          "bukhara",
          "mary",
          "ashgabat",
          "sarakhs",
          "tehran"
        ],
        "kind": "land"
      },
      {
        "nodes": [
          "almaty",
          "beineu",
          "bereket",
          "incheh",
          "tehran"
        ],
        "kind": "land"
      }
    ]
  },
  {
    "id": 4,
    "name": "青金石走廊",
    "en": "Lapis Lazuli",
    "color": "#754b99",
    "status": "区域运输基础",
    "note": "阿富汗—土库曼巴希—巴库—格鲁吉亚—欧洲，多式联运衔接。",
    "segments": [
      {
        "nodes": [
          "torghundi",
          "sarakhs",
          "ashgabat",
          "turkmenbashi"
        ],
        "kind": "land"
      },
      {
        "nodes": [
          "turkmenbashi",
          "baku"
        ],
        "kind": "sea"
      },
      {
        "nodes": [
          "baku",
          "tbilisi",
          "akhalkalaki",
          "kars",
          "istanbul"
        ],
        "kind": "land"
      },
      {
        "nodes": [
          "herat",
          "torghundi"
        ],
        "kind": "road"
      },
      {
        "nodes": [
          "turkmenbashi",
          "alat"
        ],
        "kind": "sea"
      }
    ]
  },
  {
    "id": 5,
    "name": "跨阿富汗铁路",
    "en": "Trans-Afghan",
    "color": "#727c8c",
    "status": "规划／可研",
    "note": "铁路中段尚处可研阶段；图中南段为通道方向，不代表全程铁路已运营。",
    "segments": [
      {
        "nodes": [
          "tashkent",
          "termez",
          "mazar"
        ],
        "kind": "land"
      },
      {
        "nodes": [
          "mazar",
          "kharlachi",
          "karachi"
        ],
        "kind": "planned"
      }
    ]
  },
  {
    "id": 6,
    "name": "中巴经济走廊",
    "en": "CPEC",
    "color": "#796524",
    "status": "既有公路为主",
    "note": "喀什—巴基斯坦—瓜达尔港；现有通道以公路为主，港口及铁路项目推进。",
    "segments": [
      {
        "nodes": [
          "kashgar",
          "islamabad",
          "gwadar"
        ],
        "kind": "road"
      }
    ]
  },
  {
    "id": 7,
    "name": "印度—中东—欧洲走廊",
    "en": "IMEC",
    "color": "#93566e",
    "status": "框架／未贯通",
    "note": "2023年签署框架，全程铁路尚未贯通；陆段按规划展示。",
    "segments": [
      {
        "nodes": [
          "mumbai",
          "jebel"
        ],
        "kind": "sea"
      },
      {
        "nodes": [
          "jebel",
          "riyadh",
          "jordan",
          "haifa"
        ],
        "kind": "planned"
      },
      {
        "nodes": [
          "haifa",
          "constanta"
        ],
        "kind": "sea"
      }
    ]
  },
  {
    "id": 8,
    "name": "伊拉克发展之路",
    "en": "Development Road",
    "color": "#895441",
    "status": "规划推进",
    "note": "法奥港—伊拉克—土耳其—欧洲，铁路与公路建设项目。",
    "segments": [
      {
        "nodes": [
          "faw",
          "baghdad",
          "mosul",
          "istanbul"
        ],
        "kind": "planned"
      }
    ]
  },
  {
    "id": 9,
    "name": "中吉乌铁路",
    "en": "CKU",
    "color": "#6b6188",
    "status": "建设中",
    "note": "喀什—吉尔吉斯斯坦—乌兹别克斯坦，可衔接中间走廊及伊朗通道。",
    "segments": [
      {
        "nodes": [
          "kashgar",
          "kyrgyz",
          "andijan",
          "tashkent"
        ],
        "kind": "planned"
      }
    ]
  },
  {
    id:10,name:'波兰 E20 铁路衔接',en:'Poland E20',color:'#1c517a',status:'既有铁路衔接',
    note:'马拉舍维奇经比亚瓦-波德拉斯卡、谢德尔采接入华沙。仅示波兰境内 E20 衔接，不代表跨境班期。',
    sources:[{label:'PKP PLK',url:'https://www.plk-sa.pl/files/public/user_upload/pdf/Akty_prawne_i_przepisy/Instrukcje/Wydruk/Id-12__D29__Wykaz_linii.pdf#page=85'},{label:'Polish rail network',url:'https://zsk.gov.pl/korzysci/korytarze/magistrala-wschod-zachod/'}],
    segments:[{nodes:['mala','bialapodlaska','siedlce','warsaw'],kind:'land'}]
  },
  {
    id:11,name:'哈萨克斯坦—乌兹别克斯坦铁路衔接',en:'Kazakhstan–Uzbekistan',color:'#28764c',status:'既有跨境铁路',
    note:'阿拉木图经奇姆肯特、萨雷阿加什口岸至塔什干。为中亚铁路衔接示意，不代表已确认班期。',
    sources:[{label:'Kazakhstan Temir Zholy',url:'https://railways.kz/ru/news2025/zheleznodorozhniki-kazahstana-uzbekistana-i-tadzhikistana-obsudi/'},{label:'CAREC',url:'https://www.carecprogram.org/uploads/Situation-of-Railways-in-CAREC_8th_2022-9-19_WEB.pdf#page=98'}],
    segments:[{nodes:['almaty','shymkent','saryagash','tashkent'],kind:'land'}]
  },
  {
    id:12,name:'中老铁路',en:'China–Laos Railway',color:'#008078',status:'既有客货铁路',
    note:'昆明经磨憨、磨丁及琅勃拉邦至万象。示意已通车铁路，不承诺发运班期或舱位。',
    sources:[{label:'State Council of China',url:'https://english.www.gov.cn/news/202507/18/content_WS687a0a64c6d0868f4e8f443a.html'},{label:'China–Laos rail freight',url:'https://english.www.gov.cn/archive/statistics/202603/25/content_WS69c3d865c6d00ca5f9a0a17e.html'}],
    segments:[{nodes:['kunming','mohan','boten','luangprabang','vientiane'],kind:'land'}]
  }
];

// The existing network links and named corridors belong to the same display catalog.
// These coarse shapes are already represented by more explicit waypoint chains.
export const supersededNetworkLinks=Object.freeze({
 'europe-mala':'europe-minsk → europe-brest → europe-border-mala',
 'caspian-baku':'corridor 1: Aktau–Baku ferry',
 'iran-tehran':'corridor 3: Tashkent–Bukhara–Mary–Ashgabat–Sarakhs–Tehran',
 'turkiye-istanbul':'corridor 1: Baku–Tbilisi–Kars–Istanbul',
 'iran-mary':'corridor 3: Tashkent–Bukhara–Mary',
 'iran-ashgabat':'corridor 3: Mary–Ashgabat'
});
const transportPages=[{label:'EurasiaGo · Freight Routes',url:'https://www.eurasiago.com/routes'}];
const networkFamilies=[
 {id:13,name:'中国—欧洲铁路衔接',en:'China–Europe Rail',color:'#285c9a',status:'铁路网络示意',note:'经西部口岸并衔接欧洲骨干及分拨节点。图示不保证具体通关口岸、班期或可订舱。',sources:transportPages,
  accepts:r=>r.id.startsWith('europe-')||r.kind==='main'},
 {id:14,name:'中俄铁路通道',en:'China–Russia Rail',color:'#8b4162',status:'铁路网络示意',note:'包含满洲里及二连浩特方向，与俄罗斯内陆铁路网络衔接。出运条件与边境状态以实际确认为准。',sources:transportPages,
  accepts:r=>/^(ru-|mn-|border-(manchuria|mongolia))/.test(r.id)},
 {id:15,name:'中亚及里海衔接',en:'Central Asia & Caspian Links',color:'#26734f',status:'多式联运网络示意',note:'展示中国西部口岸、中亚枢纽及里海衔接，里海段与陆运段不可视作同一班列。',sources:transportPages,
  accepts:r=>r.kind==='main'||r.kind==='central'||r.id==='caspian-aktau'},
 {id:16,name:'国内集货支线',en:'China Consolidation Feeders',color:'#5d7893',status:'集货网络示意',note:'含昆明经贵阳、怀化、株洲衔接武汉的铁路集货示意，不代表直达班列或固定运输路径。',sources:[
   ...transportPages,
   {label:'怀化国际陆港 · 西南铁路通道 / Huaihua Inland Port · Southwest rail corridor',url:'https://jkq.huaihua.gov.cn/jkq/c115232/202412/95c9cc790c8545b59d701ea77e5d4f90/files/18df034cd5be403eb76a4afe5f2c64fa.pdf#page=55'},
   {label:'湖南省 · 京广与沪昆普速铁路衔接 / Hunan · Beijing–Guangzhou & Shanghai–Kunming rail connection',url:'https://hunan.gov.cn/hnszf/xxgk/tzgg/szbm/202307/29404201/files/14a585df16834025b69d8f38eaf7b256.pdf#page=45'}
  ],extraSegments:[{nodes:['kunming','guiyang','huaihua','zhuzhou','wuhan'],kind:'land'}],
  accepts:r=>r.kind==='feeder'},
];
const tehranConnections=[
 {
  id:17,name:'阿塞拜疆—伊朗（经阿斯塔拉）',en:'Azerbaijan–Iran via Astara',color:'#bc3048',status:'铁路＋公路衔接',
  note:'阿斯塔拉—拉什特铁路尚未贯通，此段按公路接驳示意；全线不代表直达班列或可订舱。',
  sources:[
   {label:'Absheron Logistics Center',url:'https://absheronport.az/en/page/haqqimizda/about-the-center'},
   {label:'阿塞拜疆总统府 · 南北走廊 / Azerbaijan · North–South Corridor',url:'https://president.az/en/pages/view/azerbaijan/silkroad'}
  ],
  segments:[{nodes:['absheronport','baku','alyatstation','astara'],kind:'land'},{nodes:['astara','rasht'],kind:'road'},{nodes:['rasht','tehran'],kind:'land'}]
 },
 {
  id:18,name:'巴库—德黑兰（经格鲁吉亚、土耳其）',en:'Baku–Tehran via Georgia & Türkiye',color:'#007c93',status:'铁路＋公路＋铁路渡轮',
  note:'卡尔斯—塔特万按公路接驳示意；塔特万—凡城为凡湖铁路渡轮，经卡珀柯伊口岸衔接伊朗铁路。不代表直达班列或可订舱。',
  sources:[
   {label:'阿塞拜疆总统府 · 巴库—第比利斯—卡尔斯铁路 / Baku–Tbilisi–Kars Railway',url:'https://president.az/en/articles/view/25639'},
   {label:'TCDD · 土耳其铁路网 / Turkish railway network',url:'https://static.tcdd.gov.tr/webfiles/userfiles/files/sebekebildirimi/2026/321101.pdf#page=4'},
   {label:'TCDD · 凡湖铁路渡轮 / Lake Van rail ferry',url:'https://static.tcdd.gov.tr/webfiles/userfiles/files/ingilizce/sebekebildirimi/2024/6358i.pdf'}
  ],
  segments:[{nodes:['baku','tbilisi','akhalkalaki','kars'],kind:'land'},{nodes:['kars','tatvan'],kind:'road'},{nodes:['tatvan','van'],kind:'sea'},{nodes:['van','kapikoy','tehran'],kind:'land'}]
 }
];

export const corridors=[...featuredCorridors,...networkFamilies.map(({accepts,extraSegments=[],...family})=>({
 ...family,overviewSummary:false,
 segments:[...networkLinks.filter(r=>!Object.hasOwn(supersededNetworkLinks,r.id)&&accepts(r))
   .map(r=>({nodes:r.points,via:r.via,kind:r.mode==='multimodal'?'sea':'land',networkId:r.id})),...extraSegments]
})),...tehranConnections];

export function corridorNodeIds(selected='all') {
  return [...new Set(corridors.filter(c=>selected==='all'||String(c.id)===String(selected)).flatMap(c=>c.segments.flatMap(s=>s.nodes)))];
}

// A schematic edge is drawn once per transport class. Shared edges use a neutral color
// in the overview; selecting a corridor restores its own color on those edges.
export const sharedRouteColor='#516b76';
export function corridorEdges(catalog=corridors){
 const edges=new Map();
 for(const corridor of catalog)for(const segment of corridor.segments){
  const {kind}=segment;
  for(let i=1;i<segment.nodes.length;i++){
   const [a,b]=[segment.nodes[i-1],segment.nodes[i]].sort();
   if(a===b)continue;
   const key=JSON.stringify([kind,a,b]);
   if(!edges.has(key))edges.set(key,{kind,nodes:[a,b],via:[],corridors:[]});
   const entry=edges.get(key);
   if(segment.nodes.length===2&&segment.via?.length>entry.via.length){
    entry.via=a===segment.nodes[0]?segment.via:[...segment.via].reverse();
   }
   if(!entry.corridors.some(item=>item.id===corridor.id))entry.corridors.push(corridor);
  }
 }
 return [...edges.values()];
}
