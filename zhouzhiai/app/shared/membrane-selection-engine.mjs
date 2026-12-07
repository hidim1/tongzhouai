import {coilGrades,coilClass} from './membrane-pressure-class.mjs';
import {valveNoiseReview} from './membrane-valve-noise.mjs';
import {declaredDuplexGrade,needsDuplexGrade} from './membrane-duplex-grade.mjs';
import {deriveCaseWorkflow} from './membrane-case-workflow.mjs';
import {coilCaseDesign} from './membrane-case-design.mjs';
import {coilModelSelection,shellFlowRating,coilChannelDuty,coilHydraulicOptions,filterPrecisionMatches} from './membrane-coil-selection.mjs';
import {derivePiping,pipeSizeCandidates} from './membrane-piping.mjs';
import {equipmentLedger} from './membrane-equipment.mjs';
import {pressureDutyFields,pressurePointDuties,upstreamHeadKeys} from './membrane-pressure-duty.mjs';

export const SELECTION_REVISION='coil-executable-selection-20261125-v5-valve-duty';
const yn=['是','否','待确认'];
export const selectionFields=[
 {key:'casePumpPressure',label:'选泵工况压力',type:'number',unit:'bar',min:0.1},
 {key:'casePumpPressureSource',label:'选泵工况压力依据',type:'text',hint:'明确的同一工况设计输入；不由系统最高耐压推断运行压力'},
 {key:'casePipeSeries',label:'管路选径尺寸系列',options:['DN','英制卫生管']},
 {key:'casePipePressure',label:'内部管路选径压力等级',options:['PN16','PN25','PN40','PN63','PN90','PN120']},
 {key:'cipSizingMethod',label:'清洗流量估算依据',options:['中大型卷式膜准则估算','按实际持液量估算','待确认']},
 {key:'cipSizingHoldUp',label:'估算使用的实际参与持液量',type:'number',unit:'m³',min:0.1,when:['cipSizingMethod','按实际持液量估算']},
 {key:'selectionApplication',label:'应用类别',options:['工业物料','食品/卫生级','水处理','待确认']},
 {key:'selectionHighSolids',label:'高悬浮物料',options:yn},
 {key:'selectionPoorFeed',label:'高压进料质量一般或污染较重',options:yn},
 {key:'selectionHotSanitation',label:'需要热消毒',options:yn},
 {key:'selectionGeometry',label:'水力筛选规格',options:['8040F','8040C/8038C']},
 {key:'selectionChannel',label:'水力筛选流道',options:['V1','V2','V3/E3','Y4','Y5']},
 {key:'housingRating',label:'已选膜壳额定耐压',type:'number',unit:'bar',min:0.1},
 {key:'housingBasis',label:'膜壳厂家资料版本',type:'text'},
 {key:'feedAverageFactor',label:'批次平均通量供液系数',type:'number',min:3,max:5,hint:'留空沿用计算书明确的4倍；仅适用于≤40bar批次物料工况'},
 {key:'density',label:'泵工况料液密度',type:'number',unit:'kg/m³',min:0.1},
 {key:'selectionHeadBasis',label:'同一生产工况扬程依据',type:'text',hint:'用于进料泵与增压泵叠加压力换算，不混用CIP工况'},
 {key:'elementPressureDrop',label:'单支膜芯实际压差',type:'number',unit:'bar',min:0},
 {key:'selectionMedium',label:'物料类别',options:['液糖','发酵液','其他','待确认']},
 {key:'selectionMediumNote',label:'其他物料说明',type:'text',when:['selectionMedium','其他']},
 {key:'selectionSugarDuty',label:'已确认高温过滤且常温黏稠',options:yn,when:['selectionMedium','液糖']},
 {key:'selectionValveSeat',label:'已选接液阀座材质',options:['PTFE','EPDM','硅胶','氟橡胶','其他']},
 {key:'selectionValveSeatNote',label:'其他阀座材质说明',type:'text',when:['selectionValveSeat','其他']},
 {key:'selectionDiscPolished',label:'不锈钢阀板已选抛光',options:yn},
 {key:'selectionJacket',label:'温度探杆安装带夹套等特殊结构',options:yn},
 {key:'selectionProbeLength',label:'已选温度探杆长度',type:'number',unit:'mm',min:0.1}
 ,{key:'selectionControlBore',label:'比例调节阀实际通径',type:'number',unit:'mm',min:0.1}
 ,{key:'selectionValveNoise',label:'高压比例阀厂家噪声指标',type:'number',unit:'dB',min:0}
 ,{key:'selectionCheckBore',label:'止回阀实际通径',type:'number',unit:'mm',min:0.1}
 ,{key:'selectionCheckNominal',label:'止回阀厂家公称口径DN',type:'number',unit:'DN',min:0.1}
 ,{key:'selectionDualPlateAvailable',label:'该通径有双瓣型止回阀',options:yn}
 ,...pressureDutyFields
];
export const selectionFieldKeys=selectionFields.map(f=>f.key);
export const selectionModelKeys=['bom6Model','bom7Model','bom11Model','bom15Model','bom16Model','bom23Model','bom24Model','bom32Model','bom33Model','bom39Model','bom47Model','bom48Model','bom49Model','bom56Model','bom64Model'];
export const selectionEngineeringKeys=['density','housingRating','housingBasis'];
const n=v=>typeof v==='string'&&v.trim()!==''&&Number.isFinite(Number(v))?Number(v):null;
const product=(...xs)=>xs.every(x=>x!==null&&x>=0)?xs.reduce((a,b)=>a*b,1):null;
const text=x=>typeof x==='string'?x.trim():'';
// Unit comparability is shared with deterministic topology sizing.
export function filterHousingReference(model,bags){
 const filterModel=text(model),typeClauses=filterModel.split(/[，,；;。\n]/).filter(s=>/单袋|多袋/.test(s));
 const mentions=(kind)=>typeClauses.some(s=>s.includes(kind)&&!new RegExp('不(?:采用|选用)'+kind+'|非'+kind).test(s));
 const multiMention=mentions('多袋'),singleMention=mentions('单袋'),typeUncertain=typeClauses.some(s=>/待确认|待定|未确定|不确定|是否|或|候选|考虑|拟/.test(s))||!typeClauses.length&&/结构|型式/.test(filterModel)&&/待确认|待定|未确定|不确定/.test(filterModel);
 const multiBag=multiMention&&!singleMention&&!typeUncertain,singleBag=singleMention&&!multiMention&&!typeUncertain;
 // The original cost row counts filter housings (台); the guideline sizes bags
 // (袋). They are comparable only for an explicit single-bag structure or the
 // <=6 single-bag reference rule, never for a multi/unknown bag capacity.
 const comparable=singleBag||bags!==null&&bags<=6&&!multiMention&&!typeUncertain;
 return{comparable,multiBag,singleBag,multiMention,singleMention,typeUncertain};

}
export function selectionInputIssues(review={}){
 const out=[];for(const f of selectionFields){const raw=review[f.key];if(raw===undefined||raw==='')continue;if(typeof raw!=='string'||raw.length>600){out.push({key:f.key,message:'选型条件格式无效：'+f.label});continue;}if(f.options&&!f.options.includes(raw))out.push({key:f.key,message:'请选择有效的'+f.label});if(f.type==='number'){const x=n(raw);if(!/^-?\d+(?:\.\d)?$/.test(raw)||x===null||x<(f.min??0)||f.max!==undefined&&x>f.max)out.push({key:f.key,message:f.label+'超出范围或超过一位小数'});}}
 return out;
}
export function feedSelectionDemand(values={},review={}){
 const area=product(n(review.shells),n(review.cores),n(values.F11)),flux=n(values.F7),twofold=n(review.twofoldFlux),p=n(values.F14),factor=text(review.feedAverageFactor)?n(review.feedAverageFactor):4;
 const applicable=values.C8==='批次式'&&p!==null&&p<=40;
 const validFactor=factor!==null&&factor>=3&&factor<=5;
 const average=applicable&&validFactor?product(area,flux,factor):null,initial=product(area,twofold,2);
 return{area,factor:validFactor?factor:null,factorSource:text(review.feedAverageFactor)?'本模块明确选择':'计算书明确的平均通量4倍',applicable,average:average===null?null:average/1000,initial:initial===null?null:initial/1000,required:applicable&&average!==null&&initial!==null?Math.max(average,initial)/1000:values.C8==='批次式'&&p>40&&initial!==null?initial/1000:null};
}
export function evaluateCoilSelection(values={},review={},notes={},context={}){
 if(context.moduleType&&!['卷式纳滤','卷式反渗透'].includes(context.moduleType))return{revision:SELECTION_REVISION,applicable:false,checks:[],counts:{},hardConflicts:[],engineeringApproved:false};
 const checks=[],requirements=[],source=p=>'研发准则正文'+p+'页';
 const add=(id,label,status,reason,{key='',value=null,unit='',blocking=status==='conflict',...extra}={})=>checks.push({id,label,status,reason,key,value,unit,blocking,...extra});
 for(const issue of selectionInputIssues(review))add('input-'+issue.key,'选型条件','conflict',issue.message,{key:issue.key,source:'本模块明确填写'});
 const pressure=n(values.F14),grades=coilGrades,grade=coilClass(pressure)?.grade??null;
 add('pressure-grade','系统研发压力档',pressure===null?'pending':pressure<=0?'conflict':grade===null?'pending':'recommendation',grade?'按已填设计最高压力筛选的最小准则档位；不代替运行压力或逐段额定压力':'缺设计压力或已超准则表范围；不向外推定压力档',{key:'F14',value:grade,unit:'bar',candidates:grades.filter(x=>pressure>0&&x>=pressure),source:source(6)});
 const app=review.selectionApplication,hot=review.selectionHotSanitation,solids=review.selectionHighSolids;
 let housings=[];
 if(pressure>0&&app==='工业物料')housings=pressure<=40?[{cores:4,material:'FRP',priority:solids==='是'?'需结合高悬浮复核':'默认'},...(solids==='是'?[{cores:3,material:'FRP',priority:'高悬浮时考虑采用'}]:[])]:[{cores:6,material:'高压FRP',priority:'优先'},...(review.selectionPoorFeed==='是'?[{cores:4,material:'高压FRP',priority:'进料较差或污染较重时可选'}]:[])];
 else if(app==='食品/卫生级')housings=[{cores:null,material:'不锈钢',priority:'默认；装芯数由工艺和结构确认'}];
 else if(app==='水处理'&&pressure>0&&pressure<15&&['是','否'].includes(hot))housings=[{cores:null,material:hot==='是'?'不锈钢':'FRP',priority:'低压水处理条件建议'}];
 const housingMaterial=values.F21==='其他'?text(notes.F21):text(values.F21),cores=n(review.cores),stainless=/不锈钢|304|316|2205|2507|双相/.test(housingMaterial);
 const housingMismatch=housings.length&&(housings[0].material==='不锈钢'&&housingMaterial&&!stainless||/FRP/.test(housings[0].material)&&housingMaterial&&!/FRP|玻璃钢/i.test(housingMaterial));
 add('housing-options','膜壳配置筛选',!housings.length?'pending':housingMismatch?'conflict':'recommendation',!housings.length?'应用类别、压力或热消毒条件不足，膜壳材质及装芯数待确认':housingMismatch?'所选膜壳材质与准则默认条件不同，需提供特殊选型依据；不自动改写材质':'按明确条件筛选配置；高悬浮、卫生级、温度及厂家耐压仍需确认',{key:'F21',blocking:false,candidates:housings,selected:{cores,material:housingMaterial},source:source('3–4')});
 if(housings.length&&cores!==null&&housings.every(h=>h.cores!==null&&h.cores!==cores))add('housing-cores','膜壳装芯数','conflict','已填装芯数不在该应用的准则候选中，需结构及特殊工况依据，不自动替换',{key:'cores',blocking:false,value:cores,source:source('3–4')});
 const rating=n(review.housingRating);add('housing-rating','膜壳额定耐压',rating===null||pressure===null?'pending':rating<pressure?'conflict':!text(review.housingBasis)?'pending':'pass',rating!==null&&pressure!==null&&rating<pressure?'已填膜壳额定耐压低于设计压力':'只比较已填额定耐压与设计压力；厂家版本、温压降额和接口证明仍须核实',{key:'housingRating',value:rating,unit:'bar',source:source('3、37')});
 const drop=n(review.elementPressureDrop);add('element-drop','单支卷式膜芯压差',drop===null?'pending':drop>1?'conflict':'pass','按准则核对单支膜芯压损≤1bar；不将整组压差或系统压力代替',{key:'elementPressureDrop',value:drop,unit:'bar',source:source(7)});
 const coil=coilModelSelection(values.F10),geometry=coil.form?.startsWith('8040F')?'8040F':coil.form?'8040C/8038C':null;
 const geometryFilter=review.selectionGeometry||geometry,channelFilter=review.selectionChannel||coil.channel,options=coilHydraulicOptions().filter(c=>(!geometryFilter||c.geometry===geometryFilter)&&(!channelFilter||c.channel===channelFilter));
 add('coil-hydraulic-options','膜芯水力配置筛选',options.length&&geometryFilter&&channelFilter?'recommendation':'pending','优先按明确筛选条件，否则按已填型号中唯一匹配的规格与流道筛选；未明确部分保留候选，不推断分离性能或物料兼容性',{key:'F10',candidates:options,source:source('4–5')});
 if(geometry&&review.selectionGeometry&&geometry!==review.selectionGeometry||coil.channel&&review.selectionChannel&&coil.channel!==review.selectionChannel)add('coil-filter-conflict','水力筛选条件与已填膜型号','conflict','明确筛选条件与已填型号解析出的规格/流道不一致，请统一依据',{key:'selectionGeometry',source:source('4–5')});
 const channelDuty = coilChannelDuty(values, review, context.industrialGraph === true,context.standardName);
 if (channelDuty.applicable || channelDuty.conflict) {
  add('coil-flow-candidates','按生产单壳流量筛选流道',channelDuty.conflict?'conflict':channelDuty.candidates.length?'recommendation':'pending',
   channelDuty.conflict?'单壳流量、分组流量或已填规格存在差异，需核对':'按准则推荐值和最大值筛选；精确匹配推荐值仅作为水力候选',
   {key:'loopFlowA',value:channelDuty.flow,unit:'m³/h',...channelDuty,blocking:false});
 }
 const loop=n(review.loopFlowA),shellRating=shellFlowRating(values.F10,review),recommended=shellRating?.recommended??null,maximum=shellRating?.maximum??null;add('coil-flow-limit','已选单壳循环流量',recommended===null||loop===null?'pending':loop>maximum?'conflict':loop<recommended?'conflict':'pass',recommended===null?'已填设计流量可参与计算；推荐范围需明确对应膜结构与流道':`该流道推荐${recommended}、上限${maximum}m³/h；低于推荐量需明确其他适用工况或实验依据`,{key:'loopFlowA',value:loop,unit:'m³/h',blocking:loop!==null&&maximum!==null&&loop>maximum,recommended:recommended,maximum:maximum,source:source('4–5')});
 const demand=feedSelectionDemand(values,review),feed=n(review.pump0Flow);
 // A missing second duty cannot erase a shortfall against a known minimum.
 const bounds=[];
 if(demand.applicable&&demand.average!==null)bounds.push([demand.average,'平均通量 × '+demand.factor]);
 if(values.C8==='批次式'&&n(values.F14)>0&&demand.initial!==null)bounds.push([demand.initial,'浓缩两倍点通量 × 2']);
 const short=feed===null?null:bounds.filter(([q])=>feed+1e-8<q).sort((a,b)=>b[0]-a[0])[0];
 const dutyReason=short?'输料泵 '+feed+' m³/h 低于'+short[1]+'所需的 '+Number(short[0].toFixed(6))+' m³/h。请核对供液依据或重新选泵。':
  values.C8!=='批次式'?'非批次工况不套用本计算链，按该工况资料确认':`同时核对适用的平均通量系数和浓缩2倍点×2；${demand.factorSource}，不改选用泵流量`;
 add('feed-duty','批次输料泵供液需求',short?'conflict':demand.required===null||feed===null?'pending':'pass',dutyReason,{key:'pump0Flow',value:short?.[0]??demand.required,unit:'m³/h',calculation:demand,source:source('5–6')});
 const upstream=upstreamHeadKeys(review,context),automatic=new Set(context.caseLinks||[]);
 const rho=n(review.density),inlet=rho>0&&text(review.selectionHeadBasis)&&upstream?.every(key=>n(review[key])>0&&!automatic.has(key))?upstream.reduce((sum,key)=>sum+n(review[key]),0)*rho*9.80665/100000:null,declared=n(review.pump3CasingPressure);
 add('loop-inlet-pressure','循环泵入口承压需求',inlet===null||declared===null?'pending':declared+1e-9<inlet?'conflict':'pass',!upstream?'增压泵串并联关系、数量或同工况流量待核对':'按同一生产工况确认的输料和各级增压扬程与密度换算，案例自动扬程、循环泵压差和系统上限不代入',{key:'pump3CasingPressure',value:inlet,unit:'bar',source:source(7)});
 const ledger=equipmentLedger(values,notes,review),production=ledger.pipes.find(p=>p.key==='Feed')?.flow??null,cip=n(review.cipFlow),bags=production!==null&&cip!==null?Math.ceil(Math.max(production/20,cip/30)):null,selectedHousings=review.bom11State==='配置'?n(review.bom11Count):null;
 const {comparable,multiBag,singleMention,multiMention,typeUncertain}=filterHousingReference(review.bom11Model,bags);
 const capacityStatus=bags===null?'pending':!comparable?'pending':selectedHousings!==null&&selectedHousings<bags?'conflict':'recommendation';
 add('filter-capacity','生产与清洗滤袋需求',capacityStatus,'按生产每袋20m³/h、清洗每袋30m³/h计算所需袋数。'+(bags===null?'缺总供液依据不推数量':!comparable?'已填过滤器数量单位为台，结构或每台装袋数未明确，不直接与袋数比较；保留所填值，容量待确认':'单袋式参考下每台一袋，可比较所填台数；仍不代表厂家或实装确认'),{key:'bom11Count',value:bags,unit:'袋',selectedHousingCount:selectedHousings,selectedHousingUnit:'台',selectedHousingSource:review.bom11Source||null,quantityComparable:comparable,configuration:comparable?'单袋式':'结构及每台装袋数待确认',source:source(9)});
 add('filter-housing','保安过滤器结构',bags===null||typeUncertain||singleMention&&multiMention?'pending':bags<=6&&multiBag?'conflict':bags<=6?'recommendation':'pending',bags!==null&&bags<=6?'需求不超过6袋时采用单袋式；明确多袋式与本条冲突，型式未决仍待确认':'超过6袋或袋数依据不全时，不由本条推定壳体数量与每台装袋数',{key:'bom11Model',required:bags!==null&&bags<=6?'单袋式':null,source:source(9)});
 const precision=coil.filterMicron?filterPrecisionMatches(review.bom11Model,coil.filterMicron):null;add('filter-precision','所选滤袋精度',precision===false?'conflict':precision===true?'pass':'pending',coil.filterMicron?'该膜流道要求'+coil.filterMicron+'μm；已填精度须在允许范围，未知型号不猜精度':'膜流道不明，精度待确认',{key:'bom11Model',required:coil.filterMicron,source:source(9)});
 const materialLabels=['F19','F21','F22','F23','F24','F25'].map(key=>[key,values[key]==='其他'?notes[key]:values[key]]);
 const uncertainDuplex=materialLabels.filter(([,label])=>needsDuplexGrade(label)).map(([key])=>key);
 const confirmedGrades=Object.fromEntries(materialLabels.map(([key,label])=>[key,declaredDuplexGrade(label)]).filter(([,grade])=>grade));
 const hasGrade=Object.keys(confirmedGrades).length>0;
 add('duplex-grade','双相钢牌号确认',uncertainDuplex.length?'pending':hasGrade?'pass':'not-applicable',uncertainDuplex.length?'以下接液部件尚未唯一确认2205或2507：'+uncertainDuplex.join('、'):hasGrade?'已记录各分区明确的双相钢牌号；介质相容性单独核对。':'本模块未声明双相钢材质。',{keys:uncertainDuplex,confirmedGrades,source:source(32)});
 const sugar=review.selectionMedium==='液糖'&&review.selectionSugarDuty==='是',seat=review.selectionValveSeat==='其他'?text(review.selectionValveSeatNote):text(review.selectionValveSeat);
 add('sugar-seat','液糖接液阀座',!sugar?'pending':!seat?'pending':/^PTFE$/i.test(seat)?'pass':'conflict',sugar?'已确认高温过滤且常温黏稠，接液阀座要求PTFE；不代替阀体或其他密封材质':'未明确液糖及对应工况，不从物料名称推断物性或通用套用PTFE',{key:'selectionValveSeat',required:sugar?'PTFE':null,selected:seat||null,source:source(37)});
 add('sugar-disc','液糖不锈钢阀板抛光',!sugar||!['是','否'].includes(review.selectionDiscPolished)?'pending':review.selectionDiscPolished==='是'?'pass':'conflict','仅在明确液糖高温过滤/常温黏稠条件下要求不锈钢阀板抛光',{key:'selectionDiscPolished',source:source(37)});
 if(sugar)requirements.push({role:'valve',text:'接液阀座要求PTFE；不锈钢阀板要求抛光',source:source(37)});
 const tankModel=text(review.bom56Model),wafer=/对夹/.test(tankModel)&&!/非对夹|不(?:采用|选用)对夹/.test(tankModel)&&!/待确认|待选/.test(tankModel);
 add('tank-valve','CIP罐底排放阀维护连接',wafer?'conflict':/非对夹|法兰|螺纹|卡箍|焊接/.test(tankModel)?'pass':'pending','非罐顶的储罐配套阀门不能采用对夹式；本核对只定位到已明确的CIP罐底排放阀，不扩大到全部管路阀门',{key:'bom56Model',source:source(37)});
 requirements.push({role:'cipDrain',text:'罐底配套阀要求非对夹式连接',source:source(37)});
 const conductivity=n(review.permeateConductivity),conductivityKnown=conductivity!==null&&conductivity>=0&&text(review.permeateConductivitySource),flowModel=text(review.bom48Model),electromagnetic=/电磁/.test(flowModel.replace(/(?:非|排除|禁用|禁止(?:使用|选用|采用)?|不(?:得|能)?(?:使用|选用|采用|适用)|不用)\s*电磁|电磁(?:式|型)?(?:流量计)?\s*(?:不适用|禁用)/g,''));
 add('flowmeter-type','透析流量计型式筛选',!conductivityKnown?'pending':conductivity<5&&electromagnetic?'conflict':electromagnetic?'pass':'recommendation',!conductivityKnown?'缺本模块透析液/纯水电导率及依据，不借进料数据':conductivity<5?'本介质电导率低于5μS/cm，排除电磁型；其他型式仍待厂家确认':'电导率条件允许保留电磁型候选；温压、量程与介质条件仍待确认',{key:'bom48Model',excludedTypes:conductivityKnown&&conductivity<5?['电磁']:[],source:source(37)});
 const probe=n(review.selectionProbeLength),jacket=review.selectionJacket;
 add('temperature-probe','温度探杆结构',jacket==='是'?'pending':jacket==='否'?(probe===null?'recommendation':probe===50?'pass':'conflict'):'pending',jacket==='是'?'有夹套等特殊结构，需核实际插入尺寸，不能套50mm':jacket==='否'?'普通结构默认50mm；已选其他长度须核结构依据':'未确认安装结构，默认长度不等于已选厂家规格',{key:'selectionProbeLength',value:jacket==='否'?50:null,unit:'mm',blocking:false,source:source(37)});
 const axial=['bom6Model','bom15Model','bom23Model','bom32Model','bom49Model','bom64Model'].filter(k=>/轴向/.test(review[k]||'')&&!/径向|待确认/.test(review[k]||''));
 add('gauge-mount','高压压力表安装',pressure===null?'pending':pressure<40?'not-applicable':axial.length?'conflict':'recommendation',pressure>=40?'设备≥40bar优先径向安装；明确轴向的测点需复核特殊依据，不按此建议自动定型':'尚无高压适用条件',{keys:axial,blocking:false,source:source(37)});
 const sensorModels=['bom7Model','bom16Model','bom24Model','bom33Model'].map(k=>text(review[k])).filter(Boolean),fermentation=review.selectionMedium==='发酵液';
 add('fermentation-sensor','发酵液压力传感器接口',!fermentation?'not-applicable':sensorModels.some(x=>/平齐膜片|齐平膜片/.test(x)&&/螺纹/.test(x))?'recommendation':'pending','发酵液项目优先平齐膜片螺纹接口；按具体测点厂家资料核实，不从主管DN推仪表接口',{source:source(37)});
 const valveNoise=valveNoiseReview(review.bom39Model,review.selectionValveNoise);
 add('high-pressure-valve','高压比例阀降噪',valveNoise.status,valveNoise.reason,{key:'selectionValveNoise',value:valveNoise.manufacturerNoiseDb,sizingPressureBar:valveNoise.sizingPressureBar,unit:'dB',source:source('32、37')});
 add('control-bore','比例阀实际通径','pending',n(review.selectionControlBore)===null?'缺实际通径；已填法兰DN不能代替阀芯实际通径':'已记录实际通径；生产/CIP的调节范围、Cv和厂家适用性仍须确认，不以主管限速代替阀选型',{key:'selectionControlBore',value:n(review.selectionControlBore),unit:'mm',source:source(37)});
 const checkBore=n(review.selectionCheckBore),nominal=n(review.selectionCheckNominal),available=review.selectionDualPlateAvailable,checkModel=text(review.bom47Model),checkRecommendation=checkBore>0&&nominal>0&&nominal<50&&available==='否'?'升降式':checkBore>0&&available==='是'?'双瓣式':null;
 add('check-valve-structure','止回阀结构筛选',checkRecommendation?'recommendation':'pending',checkRecommendation?'按分别填写的实际通径、公称口径及双瓣型号可用性筛选；推荐结构不代表厂家型号已确认':nominal===50&&available==='否'?'原文“DN50以下”的等号边界未明确，本项待确认，不把DN换成内径判断':'优先双瓣；DN50以下且无双瓣型号时选升降式。实际通径、边界或型号可用性不明时不自动代选',{key:'selectionCheckBore',candidates:checkRecommendation?[checkRecommendation]:[],selected:checkModel||null,source:source(37)});
 add('membrane-performance','膜芯分离性能与材料相容性','pending','水力规格匹配不证明截留性能；最终浓缩物与清洗条件的产品性能、材质/密封和温压适用性继续待确认',{key:'F10',source:source('5、36–37')});
 let pipes=[];try{pipes=derivePiping(review.pipeDetails,review).pipes.map(p=>({id:p.id,...pipeSizeCandidates(p)}));}catch(error){add('pipe-input','管路条件','conflict',error.message,{key:'pipeDetails',source:'规模计算表与标准壁厚表'});}
 for(const pipe of pipes)if(pipe.status==='out-of-range')add('pipe-options-'+pipe.id,'管段'+pipe.id+'尺寸候选','conflict',pipe.reason,{key:'pipeDetails',source:'规模计算表与标准壁厚表'});
 const caseDesign=coilCaseDesign(values,review);checks.push(...caseDesign.checks);
 const workflow=deriveCaseWorkflow(values,review),duty=n(review.casePumpPressure),dutyHead=workflow.requiredBoostHead??null;
 const boosterKeys=n(review.pump1Count)===0?null:upstream?.slice(1),selectedHead=boosterKeys?.every(key=>n(review[key])>0)?boosterKeys.reduce((sum,key)=>sum+n(review[key]),0):null;
 if(duty!==null){add('case-duty-pressure','选泵工况压力与设计承压',duty<=0?'conflict':pressure===null?'pending':duty>pressure?'conflict':'pass','仅核对明确选泵工况输入；不视为实际运行或厂家批准',{key:'casePumpPressure',value:duty,unit:'bar',source:source(6)});add('case-booster-head','按明确选泵工况核对增压段总扬程',dutyHead===null||selectedHead===null?'pending':selectedHead<dutyHead?'conflict':'reference',review.sel_operationProfile==='批次停机清洗无内循环'?'无内循环，按选泵工况压力和密度换算总扬程，仅扣除进料泵扬程。':'按工况压力、密度、进料及循环泵扬程计算；来源缺失留待确认，不以设计最高压力推实际工况',{key:'pump1Head',value:dutyHead,unit:'m',source:source(6)});}
 for(const [i,message] of workflow.conflicts.entries())add('case-conflict-'+i,'案例关联条件冲突','conflict',message,{key:'casePumpPressure',source:'实操案例与研发准则'});
 if(pressureDutyFields.some(field=>text(review[field.key]))){
  const duties=Object.values(pressurePointDuties(values,review,context.caseLinks,context));
  if(!duties.length)add('pressure-duty-scope','压力测点与量程','pending','当前仅按已核对的批次式、停机 CIP、单组内循环卷式膜流程计算测点压力。');
  for(const duty of duties)add('pressure-duty-'+duty.id,duty.label+'压力与量程',duty.status,duty.reason,
   {value:duty.workingBar,unit:'bar(g)',source:duty.sources.map(s=>s.source).join(' / '),blocking:duty.pressureConflict===true});
 }
 const hardConflicts=checks.filter(c=>c.status==='conflict'&&c.blocking),counts=checks.reduce((a,c)=>(a[c.status]=(a[c.status]||0)+1,a),{});
 return{revision:SELECTION_REVISION,applicable:true,checks,counts,hardConflicts,requirements,pipeCandidates:pipes,feedDemand:demand,caseDesign,engineeringApproved:false,scope:'明确规则的条件筛选、算术与冲突核对；推荐不是厂家定型，未知口径和介质温压继续待确认'};
}
