import {supplierPurposes} from './supplier-mail.js';
const definitions=[
 ['rail',0,'铁路整柜 / 拼箱','Rail FCL / LCL',
  '铁路询价｜【填写：起运站–目的站】','Rail RFQ | [Fill in: origin–destination]',
  '请协助核对以下铁路运输采购询价：\n线路与交接点：【填写：起运站、目的站、提送地址（如需）】\n货物与货好日：【填写：品名、货好日、柜型/柜量或件数/尺寸/毛重】\n请分列铁路运费、起运和目的站杂费，并注明币种、效期、预计时效、最近班次和不含项。',
  'Could you provide a shipment-specific rail quote?\nRoute and handover points: [Fill in: origin, destination and any pickup or delivery addresses]\nCargo and readiness: [Fill in: commodity, ready date, equipment and quantity or package count, dimensions and gross weight]\nPlease break out rail freight and terminal charges at both ends, and confirm currency, validity, estimated transit time, next departures and exclusions.'],
 ['truck',0,'卡车 / 派送','Trucking / delivery',
  '卡车询价｜【填写：提货地–送货地】','Trucking RFQ | [Fill in: pickup–delivery]',
  '请协助核对以下门到门卡车询价。\n提送地点及日期：【填写：两端邮编、提送时间窗】\n货物与设备：【填写：件数、尺寸、毛重及车型/装卸要求】\n请分别列出运费、燃油、路桥、等待及额外装卸费用，并注明免费等待时间、最早可提货时间及报价效期。',
  'Could you quote the following door-to-door trucking request?\nLocations and timing: [Fill in: pickup and delivery postcodes and time windows]\nCargo and equipment: [Fill in: pieces, dimensions, gross weight, truck type and loading requirements]\nPlease itemise freight, fuel, tolls, waiting and extra handling. Include free waiting time, earliest collection and quote validity.'],
 ['warehouse',0,'仓储 / 分拨','Warehousing / distribution',
  '仓储与分拨询价｜【填写：城市】','Warehousing and distribution RFQ | [Fill in: city]',
  '请核对以下仓储及分拨需求：【填写：货物、托盘数、重量、入库日及预计储存天数】。请提供仓库地址，并分列卸货、入库、仓储、出库及贴标或分拨费用。另请注明最低收费、预约规则及效期。',
  'Could you confirm whether you can handle the following storage requirement? [Fill in: commodity, pallet count, weight, inbound date and estimated days in storage]\nPlease confirm the warehouse location and itemise unloading, inbound handling, storage, outbound handling and any labelling or distribution fees. Include minimum charges, booking requirements and validity.'],
 ['customs',0,'清关 / T1','Customs / T1 transit',
  '关务询价｜【填写：国家与口岸】','Customs / transit RFQ | [Fill in: country and border point]',
  '请确认贵司可提供以下业务的哪些关务环节：【填写：起讫地、入境点、品名及已知 HS 编码、预计到货日】。如涉及进口清关或 T1，请分开报价并列明所需单证、申报方、担保与核销安排，以及不包含的税费和第三方费用。',
  'Could you confirm which customs or transit steps you can handle for this shipment? [Fill in: origin, destination, border point, commodity and known HS code, expected arrival]\nIf import clearance or T1 transit applies, please quote them separately and confirm required documents, the declarant, guarantee and discharge arrangements, plus excluded taxes and third-party charges.'],
 ['renewal',0,'运价续期 / 附加费','Rate renewal / surcharges',
  '运价续期｜【填写：线路及原报价编号】','Rate renewal | [Fill in: lane and previous quote reference]',
  '请核对【填写：原报价号、线路、箱型、拟发运日期】是否可延用；如不可延用，请提供新版运价及效期。请注明效期按订舱、提柜出闸还是发车日期计算，并列明燃油附加费的参考指数、生效日及计算方式、等待及其他代垫费用。如方便，请给一个全包价示例。',
  'Could you confirm whether the current quote remains valid for [Fill in: quote reference, lane, equipment and planned shipment dates]? If not, please share your revised rates and validity. Please confirm whether validity is based on booking, terminal gate-out or departure, and specify the fuel index, reference date and calculation, free waiting time and any disbursement charges. An all-in worked example would help us compare.'],
 ['booking',1,'舱位确认 / 进度跟进','Booking / shipment update',
  '请确认订舱及节点｜【填写：业务编号】','Booking / shipment update | [Fill in: reference]',
  '请协助核对这票的最新安排：【填写：业务编号、线路、货好日或当前节点】。请回复舱位或车辆是否确认、截单与交货时间、最新位置及下一节点预计时间。若有延误或额外费用，请注明原因和建议方案。',
  'Could you confirm the latest arrangements for [Fill in: reference, route and readiness date or current milestone], including capacity or truck availability, cutoff and handover times, current location and estimated time at the next milestone? If there is a delay or additional charge, please explain why and suggest the next step.'],
 ['reconcile',2,'账单核对','Invoice reconciliation',
  '账单核对｜【填写：账单号或结算周期】','Invoice reconciliation | [Fill in: invoice or billing period]',
  '请协助核对【填写：账单号、涉及票号及差异项目】。请按票提供费用明细、币种及计费依据；与原报价不一致的项目请单列。如需更正发票，请回复预计出具日期。',
  'Please help reconcile [Fill in: invoice number, shipment references and disputed line items]. Please provide a breakdown by shipment, including the currency and charging basis, and identify any variances against the original quote. If a corrected invoice is needed, please confirm when it can be issued.'],
 ['onboard',3,'新供应商资料','Supplier onboarding',
  '供应商合作对接｜{{company}}','Supplier onboarding | {{company}}',
  '我们是 Eurasiago，正在评估适合【填写：服务或线路】的合作供应商。请提供公司法定名称、实际服务点、可承运或代理的范围、业务对接邮箱，以及适用的资质和责任保险资料。如部分环节由合作方操作，也请注明由谁执行。此邮件仅用于资料评估，暂不构成订舱承诺。',
  'Eurasiago is reviewing suppliers for [Fill in: service or trade lane]. Please share your legal company name, operating locations, service coverage, operations mailbox and relevant licences and liability insurance. If you subcontract any part of the service, please say which party performs it. This is an information request, not a booking commitment.']
];
export const supplierReferenceTemplates=definitions.flatMap(([id,group,zh,en,zhs,ens,zhb,enb])=>[
  {id:'reference-supplier-'+id+'-zh',purpose:supplierPurposes[group],language:'zh',name:'参考 · '+zh,subject:zhs,body:'您好 {{name}}，\n\n'+zhb+(group===3?'\n\n如不希望收到后续合作评估邮件，请回复「退订」，我们将停止此类联系。':'')},
  {id:'reference-supplier-'+id+'-en',purpose:supplierPurposes[group],language:'en',name:'参考 · '+en,subject:ens,body:'Hello {{name}},\n\n'+enb+(group===3?'\n\nIf you prefer not to receive further supplier onboarding enquiries, reply “unsubscribe” and we will stop this contact.':'')}
]);
