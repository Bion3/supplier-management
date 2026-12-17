const baseNames={xian:"Xi'an",zhengzhou:"Zhengzhou",wuhan:"Wuhan",yiwu:"Yiwu",shenzhen:"Shenzhen",alashankou:"Alashankou",khorgos:"Khorgos",almaty:"Almaty",tashkent:"Tashkent",aktau:"Aktau",baku:"Baku",tehran:"Tehran",istanbul:"Istanbul",moscow:"Moscow",mala:"Małaszewicze",warsaw:"Warsaw",hamburg:"Hamburg",duisburg:"Duisburg",paris:"Paris",milan:"Milan",budapest:"Budapest",suzhou:"Suzhou",nanjing:"Nanjing",chengdu:"Chengdu",manzhouli:"Manzhouli",zabaikalsk:"Zabaykalsk",erlian:"Erenhot",zamynuud:"Zamyn-Uud",dostyk:"Dostyk",altynkol:"Altynkol",brest:"Brest",minsk:"Minsk",prague:"Prague",rotterdam:"Rotterdam",munich:"Munich",verona:"Verona",liege:"Liège",katowice:"Katowice",vienna:"Vienna",belgrade:"Belgrade",ashgabat:"Ashgabat",mary:"Mary",london:"London",gdansk:"Gdańsk",xuzhou:"Xuzhou",shijiazhuang:"Shijiazhuang",jinan:"Jinan",shenyang:"Shenyang",changchun:"Changchun",ulaanbaatar:"Ulaanbaatar",sukhbaatar:"Sükhbaatar",naushki:"Naushki",ulanude:"Ulan-Ude",harbin:"Harbin",chita:"Chita",irkutsk:"Irkutsk",novosibirsk:"Novosibirsk",yekaterinburg:"Yekaterinburg",stpetersburg:"St. Petersburg"};
export const stationNamesEn={...baseNames,...{"astrakhan": "Astrakhan", "atyrau": "Atyrau", "beineu": "Beyneu", "bereket": "Bereket", "incheh": "Incheh Borun / Akyayla (Etrek)", "makhachkala": "Makhachkala", "astara": "Astara", "rasht": "Rasht", "anzali": "Bandar Anzali", "abbas": "Bandar Abbas", "mumbai": "Mumbai", "tbilisi": "Tbilisi", "kars": "Kars", "poti": "Poti", "constanta": "Constanța / Europe", "turkmenbashi": "Turkmenbashi", "bukhara": "Bukhara", "sarakhs": "Sarakhs", "torghundi": "Torghundi", "termez": "Termez", "mazar": "Mazar-i-Sharif", "kharlachi": "Kharlachi", "karachi": "Karachi", "kashgar": "Kashgar", "islamabad": "Islamabad", "gwadar": "Gwadar", "jebel": "Jebel Ali", "riyadh": "Riyadh", "jordan": "Jordan (Amman)", "haifa": "Haifa", "faw": "Al Faw", "baghdad": "Baghdad", "mosul": "Mosul", "kyrgyz": "Kyrgyzstan", "andijan": "Andijan", "kuryk": "Kuryk Port", "alat": "Alat Port", "herat": "Herat (direction)"}};
export const mapTerms={
 "滚轮缩放 · 点击站点看供应商":"Scroll to zoom · Select a station for suppliers",
 "线路":"Route",
 "站点列表":"Station list",
 "重置筛选":"Reset filters",
 "该区域没有此线路的站点":"No stations on this route in the selected region",
  '欧亚站点网络 · 部分国际物流通道':'Eurasian network · Selected international corridors',
  '已收录通道':'Mapped Corridors',
  '当前全部收录通道':'All Mapped Corridors',
  '共享路段':'Shared Segments',
  '全部线路统一显示：颜色区分通道，深灰表示共用路段。':'All routes use the same map: colors identify corridors and dark grey marks shared segments.',
  '欧亚物流通道':'Eurasian Logistics Corridors',
  '查看线路来源':'Route Sources',
  '部分通道依据原始示意图，新增线路参考公开铁路资料。图中节点与线路为示意，不代表实际轨道、班期、口岸状态或可订舱承诺。':'Selected corridors are based on the original schematic and public railway sources. Nodes and lines are illustrative, not exact tracks, schedules, border status or a booking commitment.',

  "运输管理 / 欧亚物流网络": "Transport / Eurasian logistics network",
  "物流通道地图": "Logistics corridor map",
  "官网欧亚站点网络 · 里海周边九条国际物流通道": "Eurasian network · Nine Caspian-region corridors",
  "前往成本测算 →": "Cost calculator →",
  "通道": "Corridor",
  "全部九条通道": "All nine corridors",
  "查找城市 / 站点": "Find city / station",
  "显示官网线路": "Show website network",
  "里海区域": "Caspian region",
  "欧亚全图": "Eurasia overview",
  "欧亚大陆运输网络": "Eurasian transport network",
  "滚轮缩放 · 拖动平移 · 点击线路查看": "Scroll to zoom · Drag to pan · Click a route",
  "既有陆运": "Existing land transport",
  "海运 / 渡轮": "Sea / ferry",
  "规划 / 建设铁路": "Planned / under-construction rail",
  "浅灰线：官网既有网络示意": "Grey lines: website network overview",
  "正在加载地理底图…": "Loading geographic basemap…",
  "里海周边物流通道": "Caspian-region logistics corridors",
  "九条通道一览": "Nine corridors",
  "关联物流通道": "Related corridors",
  "官网欧亚网络站点": "Eurasian network station",
  "未找到匹配站点": "No matching stations",
  "公路": "Road",
  "城市级通道示意 · 可通过通道卡片查看完整节点列表": "City-level schematic · Select a corridor for its full node list",
  "底图加载失败，线路与节点仍可查看，请刷新重试。": "Basemap unavailable. Routes and nodes remain visible. Refresh to retry.",
  "选择通道查看节点与运输方式。灰色线路保留官网欧亚网络，彩色线路为附件中的九条通道。": "Select a corridor to view its nodes and transport modes. Grey lines show the website network; colored lines show the nine reference corridors.",
  "通道与状态依据用户提供的 2026 年 11 月示意图整理，未实时核验。节点为城市级位置，连线表示通道关系，并非实际轨道或航线；不能直接作为可订舱或运价承诺。具体班期、通关与可用运力按实际方案核实。": "Corridors and statuses follow the supplied November 2026 schematic and have not been verified in real time. City-level nodes and connections are illustrative, not exact tracks or shipping routes. Confirm schedules, customs and capacity for each shipment.",
  "选择下方通道卡片或地图线路，查看节点、运输方式和衔接说明。": "Select a corridor card or route to view nodes, transport modes and connections.",
  "区域": "Region",
  "区域参考节点，尚未关联通道": "Regional reference node; no corridor assigned",
  "区域点位仅供定位，未标注连线不代表已开通运输服务。": "Regional nodes are location references only; they do not imply an operating transport service."
};
export const corridorEnglish={
  17:{name:'Azerbaijan–Iran via Astara',status:'Rail and road connection',note:'The Astara–Rasht railway is not complete, so this segment is shown as a road connection. This is not a direct train or a booking commitment.'},
  18:{name:'Baku–Tehran via Georgia & Türkiye',status:'Rail, road and rail ferry',note:'Kars–Tatvan is shown as a road connection. The Lake Van rail ferry links Tatvan and Van; the route connects to the Iranian railway via Kapıköy. This is not a direct train or a booking commitment.'},
  13:{name:'China–Europe rail connections',status:'Rail network schematic',note:'Western border gateways connect to the European trunk and distribution network. The map does not guarantee border access, departure dates or bookings.'},
  14:{name:'China–Russia rail corridors',status:'Rail network schematic',note:'The Manzhouli and Erenhot directions connect to Russia’s inland railway network. Operations and border status must be confirmed for each shipment.'},
  15:{name:'Central Asia and Caspian connections',status:'Multimodal network schematic',note:'Connections between western China, Central Asian hubs and Caspian interchange points. Land and Caspian legs need separate confirmation.'},
  16:{name:'Domestic consolidation feeders',status:'Consolidation network schematic',note:'Includes the schematic domestic rail connection from Kunming via Guiyang, Huaihua and Zhuzhou to Wuhan. This does not indicate a direct train or a fixed routing.'},

  10:{name:'Poland E20 rail connection',status:'Existing rail connection',note:'Małaszewicze connects to Warsaw via Biała Podlaska and Siedlce. This Polish E20 segment does not indicate a cross-border schedule.'},
  11:{name:'Kazakhstan–Uzbekistan rail connection',status:'Existing cross-border railway',note:'Almaty links to Tashkent via Shymkent and the Saryagash border crossing. Schematic Central Asian rail connection, not a confirmed schedule.'},
  12:{name:'China–Laos Railway',status:'Existing passenger and freight railway',note:'Kunming connects to Vientiane via Mohan, Boten and Luang Prabang. Existing tracks are shown; service dates and capacity are not guaranteed.'},

  "1": {
    "name": "Middle Corridor (TITR)",
    "status": "Existing multimodal services",
    "note": "China–Kazakhstan–Caspian Sea–Azerbaijan–Georgia–Europe, via Türkiye or Black Sea ports."
  },
  "2": {
    "name": "International North–South Transport Corridor",
    "status": "Existing services / rail gap",
    "note": "The Astara–Rasht rail link has a gap with road connections. Eastern and trans-Caspian branches are separate alternatives."
  },
  "3": {
    "name": "China–Central Asia–Iran rail corridor",
    "status": "Existing transport",
    "note": "Via Kazakhstan and Uzbekistan / Turkmenistan, entering Iran at Sarakhs or Incheh Borun."
  },
  "4": {
    "name": "Lapis Lazuli Corridor",
    "status": "Regional transport infrastructure",
    "note": "Afghanistan–Turkmenbashi–Baku–Georgia–Europe, with multimodal connections."
  },
  "5": {
    "name": "Trans-Afghan Railway",
    "status": "Planning / feasibility",
    "note": "The central railway section is at the feasibility stage. The southern alignment indicates a corridor direction, not an operating through railway."
  },
  "6": {
    "name": "China–Pakistan Economic Corridor (CPEC)",
    "status": "Primarily existing roads",
    "note": "Kashgar–Pakistan–Gwadar. Existing transport is mainly by road; port and railway projects are being developed."
  },
  "7": {
    "name": "India–Middle East–Europe Corridor (IMEC)",
    "status": "Framework / not fully connected",
    "note": "Framework signed in 2023. The end-to-end railway is not connected; land sections are shown as planned."
  },
  "8": {
    "name": "Iraq Development Road",
    "status": "Planning and development",
    "note": "Al Faw–Iraq–Türkiye–Europe: railway and road development projects."
  },
  "9": {
    "name": "China–Kyrgyzstan–Uzbekistan Railway",
    "status": "Under construction",
    "note": "Kashgar–Kyrgyzstan–Uzbekistan, with potential connections to the Middle Corridor and Iran corridor."
  }
};
export const normalizeSearch=value=>String(value).normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/ł/g,"l").replace(/ı/g,"i").toLowerCase();
