export const BOM_GAP_REVISION='bom-gap-review-20261116-v1';
const sources={process:'本项目步骤一、运行/CIP回路；研发准则 PDF7–8、37–39页',instrument:'研发准则 PDF42页18–23项；本项目实际测点与联锁提案',pipe:'研发准则 PDF39–42页；实操案例管路段落；本项目分区材质',electrical:'研发准则 PDF40–41页电气研发注意事项；本项目控制方式和设备明细',spare:'原成本表备品备件分区；本项目供货/备件清单尚未给出'};
const data=(reason,needs,source='instrument',limit=[])=>({category:'missing-data',reason,needs,source,limit});
const mixed=(reason,needs,source,limit)=>({category:'mixed',reason,needs,source,limit});
const rows={
 7:data('已有输料段就地压力表，不等于已要求另设压力变送器。',['确认输料段是否增设远传压力测点及安装位置','确认量程、介质/温度、接口、输出信号和独立数量']),
 8:data('未给出仪表根部隔离方式，不能默认每个仪表外加一只阀。',['逐个确认需检修隔离的仪表位号','说明独立根部阀/一体阀组、共用或单独配置及数量']),
 9:data('已给来料温度是工况值，不是新增温度计的配置数量。',['确认输料段现场温度计是否需要及位号','确认安装位置、探杆、接口、量程和数量']),
12:data('六台保安过滤器不自动意味着六套或十二只独立切换阀。',['提供过滤器并联/单台隔离与维护方案','标明公共/独立进出口手动阀位号及数量'],'process'),
14:data('过滤器数量可核对，但排污按单台还是共用总管尚未明确。',['提供过滤器厂家排污口及管汇方案','确认每台独立或集中排污、阀型和位号数量'],'process'),
16:data('已有过滤器出口就地压力表，远传压力或差压测点需求未确定。',['确认采用出口压力、进出口差压或独立差压计的监测方案','标明测点位置、接口、量程及数量']),
17:data('过滤器仪表检修阀须按已确认测点和隔离方式确定。',['提供过滤器测点清单','说明根部阀或阀组配置、连接对象和数量']),
23:data('膜组入口测点不直接等于增压泵专用就地压力表。',['确认增压泵出口是否另设就地压力表','说明与膜组测点的距离、压差、共用边界和独立数量']),
24:data('现有膜组PIT不得跨工段重复计入增压模块。',['确认增压段独立远传测点或经批准的共用测点方案','标明位号、量程、位置和数量']),
25:data('增压段仪表隔离须先确定实际仪表与阀组形式。',['给出增压段仪表位号及根部接口图','确认一体阀组或独立检修阀及数量']),
31:data('单组批次回路已具切换路径，不能据模板再增加膜组隔离阀。',['确认是否需要单组/逐壳在线隔离、切换或旁路','提供对应操作状态、阀位号、失效位和数量'],'process'),
32:data('本图两只PIT是拟设远传传感器，不能再作为两只PI重复计价。',['确认是否另加独立就地压力表或采用带现场显示的变送器','给出位置、位号、量程及独立数量']),
34:data('两只拟设PIT可核对，但独立检修阀或一体阀组尚未选定。',['提供两只PIT的厂家安装/根部接口方案','确认独立阀、阀组或共用隔离及数量']),
36:mixed('已有分区材质和工况流量，尚无带尺寸管路材料表；流程图连线条数不是管段或工程量。',['提供布置/轴测图、设备接口与实际距离','提供分区DN/PN、管长、管件、连接制式及施工供货边界'],'pipe',['当前流程图为工艺示意，不能按图上坐标换算实际管长','尚未实现从带尺寸三维布管自动提取完整管件和施工工程量']),
37:mixed('设备数量不直接决定框架套数、结构或重量。',['提供设备总体布置、框架拆分和结构图','确认材质、荷载、支撑、尺寸及供货数量'],'pipe',['尚未实现框架结构设计、强度计算及从结构图自动提取型材明细']),
41:data('未明确浓液取样点是主管、回流支路还是逐壳。',['提供浓液取样点位/质量控制要求','确认是否逐组或逐壳取样、连接形式和数量'],'process'),
42:data('现有透析侧FIT不能作为浓缩侧独立流量传感器。',['确认浓液流量监测/控制要求及测点位置','给出介质电导率、流量范围、仪表原理与数量']),
46:data('非DTRO卷式纳滤不能套用DTRO每膜组件取样阀规则。',['确认透析取样点位及是否逐壳检测','给出取样/卫生要求、阀型及数量'],'process'),
49:data('透析流量测点不等于压力测点，防倒流功能也不决定压力表数量。',['确认透析主管是否需要独立压力测点','提供量程、接口、现场/远传要求及数量']),
50:data('透析段检修阀依赖已确认仪表位号和安装方式。',['提供透析压力测点清单与根部接口方案','确认一体或独立隔离及数量']),
55:data('已有一只CIP供液切换阀；原表另列自动阀的用途及材质拆分未明。',['确认是否存在额外清洗自动阀及其回路/位号','说明与已有CIP供液阀、回液阀的关系和材质，不重复计数'],'process'),
58:mixed('已知触摸屏半自动控制需求，但未给出集中/分柜与机柜划分。',['提供电气系统图、控制架构、柜体布置和供货范围','明确PLC/I/O、驱动及现场控制分工后确认控制柜数量'],'electrical',['尚未实现依据工艺PFD自动设计电气柜并进行柜内布置/回路验算']),
59:mixed('三台工艺泵及其变频功能可列出，不能直接推出动力柜的分柜数量。',['提供配电/主回路图及集中或分体方案','补齐电机选型功率、供电/防护要求、柜体划分和数量'],'electrical',['尚未实现配电柜回路、热设计及柜内布置的自动工程设计']),
60:mixed('触摸屏/半自动不是PLC台数和I/O模块数量的直接依据。',['提供批准的I/O表、通讯与控制架构','明确PLC型号、点数余量、远程站/冗余方案及数量'],'electrical',['尚未实现从未批准的联锁提案自动生成并验证PLC硬件组态']),
61:mixed('已明确需要现场触摸屏，数量与安装站点仍未填写。',['确认触摸屏安装站点、独立操作面板及数量','提供显示尺寸、防护/环境、通讯和供电要求'],'electrical',['当前不能从“需要触屏”自动决定操作站布局和触屏数量；可保留明确填写的数量及依据']),
62:mixed('已有泵、变频和仪表功能清单；缺路径、供电/信号规格和工程范围。',['提供电气系统/I/O清单、电机与仪表供电信号参数','提供设备距离、桥架/穿线管走向及客户/我方施工边界'],'electrical',['可展示准则的每设备/阀/传感器配线参考关系，但不能据PFD量取真实长度','尚未实现完整电缆选型、桥架布置及安装工程量自动核算']),
64:data('在用压力表或PIT数量均不等于备用压力表数量。',['提供合同备件清单或备件策略','明确压力表型式、量程、接口、备件数量及是否随设备包含'],'spare'),
65:data('在用温度传感器不是备用温度计。',['提供备用温度仪表清单','明确温度计/传感器型式、量程、探杆、接口和数量'],'spare'),
66:data('六台单袋过滤器只反映在用过滤功能，不能推出随货备袋数量。',['提供备袋供货数量或更换/库存策略','确认滤袋规格、精度、材质、接口和包装数量'],'spare'),
67:data('工具箱是否随货、按机组还是按项目配置尚未约定。',['提供合同附件/工具清单','明确工具箱内容、配置口径和数量'],'spare'),
68:data('已知8040四芯膜壳设计，不代表拆膜工具随货数量。',['提供膜壳厂家装拆要求及随货工具清单','明确拆膜工具型号、适配范围及供货数量'],'spare')
};
const fieldLabels={C20:'自控程度',C21:'现场触屏显示',C23:'电气柜资质（不是柜体数量）',F22:'外围管道材质',F23:'供料浓缩管路材质',F24:'高压管路材质',F25:'透析管路材质'};
export function reviewProjectGap(entry,ledger){
 const n=Number(entry.key?.replace('cost-','')),spec=entry.requirementBasis?data(entry.requirementBasis,['核对本项目图纸、独立管路或测点及供货范围，确认实际数量'],'process'):rows[n]||data('本项目尚无该项可核对的数量依据。',['提供本项目配置/数量依据及对应位号或资料版本'],'process'),parts=ledger.parts||[],context=ledger.context||{},available=[];
 const add=(label,value,source)=>{if(value!==undefined&&value!==null&&value!=='')available.push({label,value,source});};
 if(entry.requirementBasis)add('已明确的设计要求',entry.model,entry.requirementBasis);
 if([36,37,58,59,60,61,62].includes(n)){add('工艺泵',parts.filter(p=>p.type==='PK').length+'台（本图设计运行数量，不含未确认备用）','本项目实际部件明细');add('已选膜壳/设计膜芯',`${ledger.design?.shells??'待确认'}只 / ${ledger.design?.elements??'待确认'}支`,'本项目设计明细');}
 if(n===36)for(const k of ['F22','F23','F24','F25'])add(fieldLabels[k],context[k],'步骤一明确填写');
 if([58,59,60,61,62].includes(n))for(const k of ['C20','C21','C23'])add(fieldLabels[k],context[k],'步骤一明确填写');
 if(n===66)add('在用单袋保安过滤器',parts.filter(p=>/^bag\d+$/.test(p.id)).length+'台；不是备件数量','本项目设计明细');
 if(n===34)add('膜组拟设压力传感器',parts.filter(p=>['memInPI','memOutPI'].includes(p.id)).map(p=>p.tag).join('、'),'实际PIT位号；不是检修阀数量');
 if(n===55)add('已在其他条目对应的清洗供液切换阀',parts.find(p=>p.id==='cipSelect')?.tag,'本项目部件明细；不借用或重复计数');
 const input=entry.inputDeclaration;if(input){add('已填写配置',input.state,'步骤一其他设备明细');add('已填写数量（尚未完成核对）',input.quantity,'步骤一其他设备明细；不冒充CAD回读数量');add('已填写依据',input.source,'用户明确填写，真实性/适用性待核对');}
 return{revision:BOM_GAP_REVISION,category:input?.quantity!==null&&input?.quantity!==undefined&&spec.category==='missing-data'?'mixed':spec.category,categoryLabel:spec.category==='mixed'||input?.quantity!==null&&input?.quantity!==undefined?'资料不足与能力边界并存':'资料不足 / 设计决策待确认',reason:spec.reason,available,needed:spec.needs,capabilityLimitations:[...spec.limit,...(input?.quantity!==null&&input?.quantity!==undefined?['已保留填写数量和依据；未接入当前工艺图的配置不伪称已完成图纸数量核对']:[])],basis:[sources[spec.source]],inputLocation:`步骤一 → 工艺设计参数 → 设计核对 → 阀门、仪表及其他设备明细 → ${entry.section||''} / ${entry.name||''}；也可补本项目图纸/资料版本`,quantityPolicy:'无直接来源或未完成配置确认时，核对数量保持空白；不从模板、相邻部件或另一项目补数。',presence: n===61&&context.C21==='需要'?'已明确需要触摸屏；独立数量待确认':null};
}
export function gapSummary(view){const rows=(view.rows||[]).filter(r=>r.status==='pending'),counts={missingData:0,capability:0,mixed:0,unclassified:0};for(const r of rows){const cat=r.gapReview?.category;counts[cat==='missing-data'?'missingData':cat==='capability-gap'?'capability':cat==='mixed'?'mixed':'unclassified']++;}return{revision:BOM_GAP_REVISION,total:rows.length,counts,items:rows.map(r=>({id:r.id,name:r.name,section:r.section,quantity:r.quantity,...r.gapReview}))};}
export function pendingChecklist(result,viewId){const view=result.views.find(v=>v.viewId===viewId)||(viewId?null:result.views.find(v=>v.rows?.length));if(!view)throw Error('请选择含部件明细的核对视图');const review=gapSummary(view),out=['部件待确认：已有依据、缺少资料与能力边界',`视图：${view.title||view.viewId}`,`待确认 ${review.total} 项；资料不足 ${review.counts.missingData}；仅能力不足 ${review.counts.capability}；混合 ${review.counts.mixed}。`,'核对数量留空不等于不配置，也不等于0。配置存在性、数量、选型和采购批准分别确认。',''];for(const r of view.rows.filter(r=>r.status==='pending')){const g=r.gapReview;out.push(`${r.id}｜${r.section}｜${r.name}`,`分类：${g?.categoryLabel||r.cause?.label||'待核对'}`,`原因：${g?.reason||r.reason}`,...(g?.available||[]).map(e=>`已有：${e.label} = ${e.value}（${e.source}）`),...(g?.needed||r.cause?.needed||[]).map(t=>'需补：'+t),...(g?.capabilityLimitations||[]).map(t=>'能力边界：'+t),...(g?.basis||[]).map(t=>'核查依据：'+t),g?.inputLocation?'补充位置：'+g.inputLocation:'',g?.quantityPolicy||'未确认数量不补猜。','');}return out.join('\n');}
