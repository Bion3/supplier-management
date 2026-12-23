const labels={
 INSERT:'新增',UPDATE:'修改',DELETE:'删除',status:'状态',role:'客户类型',development_stage:'开发阶段',is_key_customer:'重点客户',
 company_name:'公司名称',company_id:'客户编号',supplier_id:'供应商编号',email_allowed:'允许联系',mail_send_reviewed_at:'人工确认时间',mail_dns_result:'邮箱核实结果',mail_stop_reason:'停发原因',channel:'联系方式类型',value:'联系方式',name:'名称',region:'地区',city:'城市',country:'国家',owner:'负责人',next_date:'下次跟进',
 quote:'报价项目',selling_values:'销售金额',operation_fees:'费用',operation_percentages:'费率',public_enabled:'官网启用',purchase_amount:'采购金额',selling_price_override:'销售价格',purchase_price_override:'采购价格',markup_percent:'加价比例',valid_from:'有效期开始',valid_until:'有效期结束',unit_price_low:'最低售价',unit_price_high:'最高售价',currency:'币种',origin:'起运站',destination:'目的站',scheduled_at:'计划发送',sent_at:'发送时间',reply_status:'回复状态',delivery_status:'发送结果',body:'正文',subject:'主题',notes:'备注',source_refs:'来源',bank_info:'银行信息',email:'邮箱',phone:'电话',contact_name:'联系人',data:'订单内容',created_by:'创建人',updated_by:'修改人',enabled:'启用'
};
export function auditFieldLabel(key){return labels[key]||key;}
export function auditOperationLabel(op){return labels[op]||op;}
export function auditValue(value){
 if(value===undefined||value===null)return '—';
 if(typeof value==='boolean')return value?'是':'否';
 if(typeof value==='object')return JSON.stringify(value,null,2);
 return String(value);
}
export function auditDate(now=new Date()){
 return new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
}
export function auditTime(value){
 const date=new Date(value);
 if(!Number.isFinite(date.getTime()))return '—';
 return new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).format(date);
}
export function nextAuditDate(date){
 const at=new Date(date+'T00:00:00+08:00');
 if(!Number.isFinite(at.getTime()))throw Error('请选择有效日期');
 return auditDate(new Date(at.getTime()+86400000));
}
export function auditRequest(filters,before=null){
 if(!filters.from||!filters.to||filters.from>filters.to)throw Error('开始日期不能晚于结束日期');
 const from=filters.from+'T00:00:00+08:00',to=nextAuditDate(filters.to)+'T00:00:00+08:00';
 const period=(Date.parse(to)-Date.parse(from))/86400000;
 if(!Number.isFinite(period)||period<1||period>366)throw Error('日期范围最多366天');
 return {p_from:from,p_to:to,p_module:filters.module||null,p_operation:filters.operation||null,p_actor:filters.actor||null,p_query:filters.query?.trim()||null,p_before_id:before,p_limit:50};
}
