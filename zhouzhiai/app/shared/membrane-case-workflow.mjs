import {standardPumpKeys,standardProposals} from './membrane-standard-design.mjs';
import {upstreamHeadKeys} from './membrane-pressure-duty.mjs';
import {pumpPortForLink} from './membrane-pump-ports.mjs';
import sizingBasis from './membrane-known-basis.json' with {type:'json'};
import {coilCaseDesign} from './membrane-case-design.mjs';
import {coilModelSelection,shellFlowRating} from './membrane-coil-selection.mjs';
import {pipeBasis,pipeLinks,wallLookup,pipeDutyReview,normalizePiping} from './membrane-piping.mjs';
export const CASE_WORKFLOW_REVISION='case-workflow-20261204-v6-no-loop-head';
const baseLinks=['twofoldFlux','cores','shells','loopGroups','shellsA','groupsA','shellsB','groupsB','loopFlowA','pump0Flow','pump1Flow','pump3Flow','pump3Head','pump4Flow','pump4Head','pump5Flow','pump1Head','pump0Count','pump1Count','pump2Count','pump5Count','bom11Model'];
export const caseLinkedKeys=[...new Set([...baseLinks,...standardPumpKeys])];
const num=x=>typeof x==='string'&&x.trim()!==''&&Number.isFinite(Number(x))?Number(x):null;
const ceil1=x=>Number.isFinite(x)?String(Math.ceil((x-1e-9)*10)/10):null;
const present=x=>typeof x==='string'&&x.trim()!=='';
// Only explicit pump/cleaning relations count. Unrelated shared cabinets and
// negative, conflicting or tentative wording cannot approve a common pump.
export function sharedFeedCleaningEvidence(text=''){
 const clauses=String(text).split(/[。；;，,\n]/).map(s=>s.trim()).filter(Boolean),target=s=>/(?:进料|输料)泵/.test(s)&&/清洗|CIP/i.test(s),uncertain=/(?:不(?:能|可|应|宜|会|再|予|需要|一定|确定|与|和|承担|参与|负责|共用|兼|用于|用作|用)|未(?:必|确认|确定|共用|兼)|禁止|不得|无需|没有|已取消|待确认|待定|可能|或许|也许|假设|如果|原方案|旧方案|示例|拟|计划|考虑|能否|是否)/;
 const relation=/(?:进料|输料)泵\s*(?:同时|明确|已确认)?\s*兼(?:作|顾|用于|用作)?(?:清洗|CIP)|(?:进料|输料)泵\s*共用(?:于)?(?:清洗|CIP)|(?:进料|输料)泵\s*(?:与|和)\s*(?:CIP|清洗)泵\s*共用$|(?:CIP|清洗)泵\s*(?:与|和)\s*(?:进料|输料)泵\s*共用$|(?:清洗|CIP)\s*共用(?:进料|输料)泵|共用(?:进料|输料)泵\s*(?:清洗|CIP)/i;
 const related=clauses.filter(target),negative=related.filter(s=>uncertain.test(s)),positive=related.filter(s=>relation.test(s)&&!uncertain.test(s));return{confirmed:positive.length>0&&!negative.length,positive,unresolved:negative};
}
// Accept an explicit current arrangement. A legacy example, an alternative,
// a conditional design or a second group cannot authorize a single-loop layout.
function confirmedSingleLoop(intro) {
 const sentences=String(intro).normalize('NFKC').split(/[。；;\n]/).filter(s=>s.includes('内循环'));
 if(!sentences.length)return false;
 const uncertain=/示例|案例|参考|原方案|旧方案|此前|曾经|待定|待确认|另议|可能|计划|考虑|如果|若|假设|暂定|备选|拟|建议|预计|预留|可选|可采用|是否|[?？]|(?:或|改为)|(?:无|取消|不用|不设|不采用|无需|并非|不是|未确定|未确认)/;
 const explicit=/^(?:(?:本项目|本装置|系统|本模块)?(?:明确采用|采用|设有|设置|设|为|共设|共计|共)?)\s*(?:1|一|单)\s*组\s*内循环(?:系统|回路)?$/;
 return sentences.every(sentence=>!uncertain.test(sentence)&&sentence.split(/[、，,:：]/).filter(c=>c.includes('内循环')).every(c=>explicit.test(c.trim())));
}
// Only independently entered duties/arrangements can be inverted. Automatic outputs
// cannot become the evidence for their own inputs when a user clears a source.
export function confirmedArrangementValues(review={},linked=[]){
 const automatic=new Set(linked);
 const direct=key=>automatic.has(key)?null:num(review[key]);
 const result={},size=direct('shellsA'),groups=direct('groupsA');
 if(review.sel_operationProfile==='批次停机清洗无内循环'||!Number.isSafeInteger(size)||size<1||!Number.isSafeInteger(groups)||groups<1)return result;
 if(direct('loopGroups')===1&&groups===1&&!(num(review.groupsB)>0)&&!(num(review.shellsB)>0))result.shells=String(size);
 const pump=direct('pump3Flow'),rate=pump/size;
 if(pump>0&&Math.abs(rate*10-Math.round(rate*10))<1e-8&&Math.round(rate*10)>0)result.loopFlowA=String(Math.round(rate*10)/10);
 return result;
}
export function missingArrangementValues(node){
 if(!['卷式纳滤','卷式反渗透'].includes(node?.type))return {};
 const review=node.review||{},values=review.values||{};
 return Object.fromEntries(Object.entries(confirmedArrangementValues(values,review.caseLinks)).filter(([key])=>!present(values[key])));
}
export function deriveCaseWorkflow(values={},review={},linked=[],lab=null,standardName=null){
 const r={...review},auto=new Set(linked);for(const k of auto)if(caseLinkedKeys.includes(k)&&(k!=='twofoldFlux'||lab!==null))delete r[k];
 const standard=standardProposals(values,r,standardName);
 const proposals={},sources={},pending=[],conflicts=[];
 if(standard){
  for(const [key,value] of Object.entries(standard.values)){
   proposals[key]=String(value);sources[key]=standard.source;
   if(!present(r[key]))r[key]=String(value);
  }
  if(standard.pending.length)pending.push('部分泵已有独立参数或版本冲突，需按项目核对。');
 }
 const offer=(key,value,source)=>{if(standard?.values[key]!==undefined)return;
  if(standard&&key.startsWith('pump')&&standard.pending.includes(key.slice(0,5)))return;
  if(value===null||value===undefined)return;const v=typeof value==='number'?ceil1(value):value;proposals[key]=v;sources[key]=source;if(!present(r[key]))r[key]=v;};
 if(lab?.twofold!=null)offer('twofoldFlux',String(lab.twofold),'实操案例：取本模块对应实验中浓缩两倍点的通量');
 const intro=values.processRequirement||'';
 const pressure=num(values.F14),model=coilModelSelection(values.F10),app=review.selectionApplication,industrial=app==='工业物料',batch=values.C8==='批次式',noLoop=review.sel_operationProfile==='批次停机清洗无内循环';
 const singleSpecified=num(r.loopGroups)===1;
 const standardGrouping=confirmedSingleLoop(intro)||(!/循环|分组|串联|分段/.test(intro)&&(industrial||singleSpecified));
 const single=batch&&!noLoop&&(!present(r.loopGroups)||singleSpecified)&&standardGrouping;
 const secondArrangement=num(r.groupsB)>0||num(r.shellsB)>0;

 if(industrial&&pressure>0&&(!values.F21||values.F21==='FRP')){if(pressure<=40&&review.selectionHighSolids==='否')offer('cores',4,'准则正文3页：≤40bar工业物料常规四芯；已明确非高悬浮');else if(pressure>40&&review.selectionPoorFeed==='否')offer('cores',6,'准则正文3页：高压优先六芯；已明确进料条件');else if(!present(r.cores))pending.push('膜壳装芯：高悬浮/进料条件或具体结构未唯一确定');}
 const arrangement=confirmedArrangementValues(review,linked);
 if(arrangement.shells)offer('shells',arrangement.shells,'本模块已填单组排列：每组膜壳数 × 1 组');
 let calc=coilCaseDesign(values,r);if(!arrangement.shells&&calc.requiredShells!==null)offer('shells',calc.requiredShells,'实操案例：理论膜数量÷每壳装芯数，严格向上取整');
 const firstCompatible=(!present(r.groupsA)||num(r.groupsA)===1)&&(!present(r.shellsA)||num(r.shellsA)===num(r.shells));
 if(single&&num(r.shells)>0&&!secondArrangement&&firstCompatible){offer('loopGroups',1,'实操案例批次式单组内循环');offer('shellsA',num(r.shells),'本模块已选膜壳全部进入单组内循环');offer('groupsA',1,'实操案例批次单组');offer('shellsB',0,'本项目采用单组排列，不另增第二排列');offer('groupsB',0,'本项目采用单组排列，不另增第二排列');}
 else if(batch&&!noLoop&&!present(r.loopGroups))pending.push('循环分组未明确为单组；不套用案例分组');
 else if(values.C8==='连续式')pending.push('连续式分组须依据倍数点通量模拟，本次不从批次案例代入');
 const rating=shellFlowRating(values.F10,r);
 if(!noLoop&&arrangement.loopFlowA){
  offer('loopFlowA',arrangement.loopFlowA,'排列一已填单泵设计流量 ÷ 单组并联膜壳数；作为项目设计流量');
 }else if(!noLoop&&industrial&&rating)offer('loopFlowA',rating.recommended,model.source.flow+'；本模块膜结构及流道对应的推荐值');
 calc=coilCaseDesign(values,r);if(single&&!secondArrangement&&firstCompatible&&num(r.shellsA)>0&&num(r.loopFlowA)>0)offer('pump3Flow',num(r.shellsA)*num(r.loopFlowA),'实操案例：单壳推荐流量×单组并联膜壳数');
 const continuous=values.C8==='连续式';
 const validArrangement=continuous&&!noLoop&&num(r.shells)>0&&num(r.loopGroups)>0&&calc.arrangedShells===num(r.shells)&&calc.arrangedGroups===num(r.loopGroups);
 if(validArrangement){
  if(num(r.groupsA)>0&&num(r.shellsA)>0&&num(r.loopFlowA)>0)offer('pump3Flow',num(r.shellsA)*num(r.loopFlowA),'已确认连续式排列一：每组膜壳数×单壳循环流量');
  if(num(r.groupsB)>0&&num(r.shellsB)>0&&industrial&&model.recommended>0)offer('pump4Flow',num(r.shellsB)*model.recommended,'已确认连续式排列二：每组膜壳数×本模块膜型及流道推荐流量');
  if(num(r.groupsB)>0&&calc.loopHead!==null)offer('pump4Head',calc.loopHead,'同模块每壳装芯数及已答疑的工业物料循环泵扬程');
 }
 if(calc.loopHead!==null&&num(r.groupsA)!==0)offer('pump3Head',calc.loopHead,'实操案例及已答疑：单壳装芯数×5m＋5m，生产工况设计参考');
 const shared=values.C24==='不需要'&&sharedFeedCleaningEvidence(intro).confirmed,separate=values.C24==='需要';
 const production=calc.production.productionRequired,clean=calc.cleaning.actualFlow>0?calc.cleaning.actualFlow:calc.cleaning.applicableFlow;
 if(separate&&clean>0)offer('pump5Flow',clean,'独立清洗泵：优先使用明确的清洗工况流量，其次使用本模块已选估算方法');
 const feed=shared?(production!==null&&clean!==null?Math.max(production,clean):null):separate?production:null;
 if(feed!==null){offer('pump0Flow',feed,shared?'案例：生产需求、二倍点需求及共用清洗需求取最大值；设计供液量':'准则：对应运行模式的生产供液需求，独立清洗另核');offer('pump1Flow',num(r.pump0Flow),'准则正文6页：增压泵设计流量与本工况输料泵一致');}
 else pending.push('进料/增压泵供液：运行模式、二倍点、清洗适用依据或共用配置不完整；不补零');
 const qty=(re,name)=>{const m=intro.match(re);return m?Number(m[1]):null;};
 offer('pump0Count',qty(/([1-9]\d*)台(?:输料|进料)泵/),'本模块工艺说明明确的进料泵设计数量');
 offer('pump1Count',qty(/([1-9]\d*)台增压泵/),'本模块工艺说明明确的增压泵设计数量');
 if(/不(?:另)?配(?:置)?第二台增压泵/.test(intro))offer('pump2Count',0,'本模块工艺说明明确不另配第二台增压泵');
 if(shared)offer('pump5Count',0,'模块已选择不配置独立CIP泵，说明明确进料泵兼清洗');
 let requiredBoostHead=null;
 const dutyPressure=num(review.casePumpPressure),rho=num(review.density),feedHead=num(r.pump0Head);
 // 准则正文1–2页的无内循环路径不经过循环泵。只在扬程平衡中省去该项，不填一台零扬程泵。
 const activeLoop=noLoop&&(confirmedSingleLoop(intro)||['loopGroups','groupsA','groupsB','shellsA','shellsB','pump3Count','pump4Count'].some(k=>num(r[k])>0));
 const incompatible=noLoop&&(!batch||values.C9!=='停机 CIP'||activeLoop||num(r.pump0Count)===0);
 const loopHead=noLoop?0:num(r.pump3Head);
 const overPressure=pressure!==null&&dutyPressure>pressure;
 if(overPressure)conflicts.push('选泵工况压力超过设计最高压力');
 if(activeLoop)conflicts.push('无内循环模式与工艺说明、循环排列或循环泵数量冲突，请核对本模块配置');
 if(noLoop&&!activeLoop&&['pump3Head','pump4Head'].some(k=>num(r[k])>0))pending.push('无内循环模式下，已填循环泵扬程不参与增压段计算，请核对原填写值');
 if(!incompatible&&!overPressure&&dutyPressure>0&&rho>0&&feedHead>0&&(noLoop||loopHead>0)&&present(review.casePumpPressureSource)){
  const head=dutyPressure*100000/(rho*9.80665)-feedHead-loopHead;
  if(head>0){
   requiredBoostHead=Number(ceil1(head));
   if(num(r.pump2Count)>0||num(r.pump1Count)>1||standard)pending.push('增压段所需总扬程 '+requiredBoostHead+' m，各台分配按串并联配置核对。');
   else if(num(r.pump1Count)===0||(noLoop&&(num(r.pump1Count)!==1||num(r.pump2Count)!==0)))pending.push('增压段所需总扬程 '+requiredBoostHead+' m，核对增压泵配置后再分配。');
   else offer('pump1Head',head,noLoop?'准则正文1、2、6页，批次停机清洗无内循环。选泵工况压力换算总扬程后仅扣除进料泵扬程。':'准则正文6页：明确选泵工况压力换算总扬程，减进料和循环泵扬程；不是按系统最高耐压推实际运行点');
  }else conflicts.push('选泵工况压力的总扬程不足以分配给进料、循环及增压泵');
 }else if(incompatible)pending.push('请核对批次运行、停机清洗、进料泵和无内循环配置后再计算增压段扬程');
 else if(!overPressure)pending.push('增压泵扬程需明确选泵工况压力及依据、密度、进料泵扬程'+(noLoop?'':'和循环泵扬程'));
 if(model.filterMicron&&num(r.pump0Flow)>0&&clean!==null){const bags=Math.max(Math.ceil(num(r.pump0Flow)/20),Math.ceil(clean/30));if(bags<=6)offer('bom11Model','单袋式；滤袋'+model.filterMicron+'μm','准则正文9页：物料20m³/h/袋、清洗30m³/h/袋，≤6袋采用单袋式，精度按膜流道');else pending.push('超过6袋：多袋壳结构和装袋数待确定');}
 for(const[key,value]of Object.entries(proposals))if(present(review[key])&&!auto.has(key)&&review[key]!==value&&['pump0Flow','pump1Flow','pump3Flow'].includes(key)&&num(review[key])<Number(value))conflicts.push(key+'已填流量低于本次规则计算需求'+value+'m³/h');
 calc=coilCaseDesign(values,r);
 return{revision:CASE_WORKFLOW_REVISION,proposals,sources,values:r,caseDesign:calc,pending,conflicts,requiredBoostHead,engineeringApproved:false};
}
// Saved automatic links are engineering provenance. Recompute only those
// explicitly linked keys; a manual edit removes its link in the existing UI.
export function caseLinkKeys(value){return Array.isArray(value)?[...new Set(value.filter(k=>typeof k==='string'&&caseLinkedKeys.includes(k)))].sort():[];}
export function resolveCaseReview(values,review={},lab={}){
 const links=caseLinkKeys(review?.caseLinks);
 if(review?.standardName&&!standardProposals(values,Object.fromEntries(Object.entries(review.values||{}).filter(([k])=>!links.includes(k))),review.standardName)){
  review={...review};delete review.standardName;
 }
 if(!links.length)return review;
 const plan=deriveCaseWorkflow(values,review.values||{},links,lab,review.standardName),resolved={...review.values};
 for(const key of links)if(plan.proposals[key]!==undefined)resolved[key]=plan.proposals[key];else delete resolved[key];
 return {...review,caseLinks:links,values:resolved};
}
// Resolved series/pressure levels enter exact wall-table selection.
// Existing project segments, supplied boundaries and measured quantities are never replaced.
export function casePipePlan(values={},review={},allowCipSupply=true,context={}){
 const series=review.casePipeSeries,pn=review.casePipePressure,choice=review.designBasis,feed=num(review.pump0Flow),loop=num(review.pump3Flow),hours=num(values.C11),total=num(values.C10),recovery=num(values.C12),factor=num(values.concentrationFactor),water=num(values.C15);
 const product=hours>0?(choice==='回收率'&&total!==null&&recovery!==null?total*recovery/100/hours:choice==='浓缩倍率'&&total!==null&&factor>=1&&water!==null?(total-total/factor+water)/hours:null):null;
 const original=normalizePiping(review.pipeDetails),pipes=[...original.pipes],changes=[],pending=[];
 if(!['DN','英制卫生管'].includes(series)||!pn||!num(values.F14)||Number(pn.slice(2))<num(values.F14))return{pipes:original,changes,pending:['请明确尺寸系列及不低于本模块设计压力的管路压力等级；不跨系列或提高PN代选']};
 // Use the same confirmed route as the pressure balance and CAD. Do not
 // transfer lengths or fittings between the old single outlet and two new legs.
 const upstream=upstreamHeadKeys(review,context);
 const outlets=!upstream?[]:upstream.length===3?['booster__booster2','booster2__loopMix']:['booster__loopMix'];
 if(!upstream)pending.push('增压泵连接方式或流量待核对，未自动添加出口管段。');
 if(pipes.some(p=>['booster__loopMix','booster__booster2','booster2__loopMix'].includes(p.link)&&!outlets.includes(p.link)))pending.push('已保留原增压出口管段，连接位置与当前流程不一致，请核对。');
 const specs=[['feed-pump','J',feed,values.F23],['booster-in','J',feed,values.F23],...outlets.map(link=>[link,'J',feed,values.F24]),['membrane-in','L',loop,values.F24],['loop-return','L',loop,values.F24],['perHeader__perCheck','K',product,values.F25],['perCheck__perSelector','K',product,values.F25],['perSelector__perProduct','K',product,values.F25]];
 if(values.C9==='停机 CIP'&&values.C25==='需要'&&values.C24==='不需要'&&sharedFeedCleaningEvidence(values.processRequirement).confirmed){
  const cip=num(review.cipFlow);
  // Return branches are sized only on their own declared pressure level.
  // The production reference grade selected here cannot supply that evidence.
  const cipMaterial=String(review.sel_cipPipeMaterial||'').trim();
  if(cip>0&&allowCipSupply&&/^(?:(?:SUS|SS|不锈钢)\s*)?(?:304|316L?)$/i.test(cipMaterial)){
   specs.push(['cip-in','P',cip,cipMaterial.replace(/^(?:SUS|SS|不锈钢)\s*/i,'').toUpperCase()]);
  }
 }
 const sizes=[...new Set(pipeBasis.rows.filter(x=>x.pressure===pn&&(series==='DN'?/^DN\d+$/.test(x.size):x.size.endsWith('"'))).map(x=>x.size))];
 for(const[link,category,q,material]of specs){
  if(pipes.some(p=>p.link===link))continue;
  // A declared connection on the other side of the valve/filter takes priority.
  const existingAdjacent=category==='P'?['cipBottom__cipY','cipSelect__suction']:[];
  if(pipes.some(p=>existingAdjacent.includes(p.link)&&(p.size||p.pressure||p.material)))continue;
  if(!(q>0)||!material||['其他','按URS材质要求','根据水质确定材质','双相钢'].includes(material)){pending.push(link+'缺流量或明确接液材质');continue;}
  const cipDuty=category==='P',mode=cipDuty?'cip':'production';
  const source=cipDuty?'CIP工况参考选径；规模计算表!'+category+'70限速、标准壁厚表同系列同PN；按清洗流量核对，连接与实际承压待确认':'本模块案例选径；规模表J/K/L70限速＋标准壁厚表同系列同PN；设计供液能力，不是实际流量或实测长度';
  const base={id:'case'+String(pipes.length+1).padStart(2,'0'),link,pressure:pn,material,owner:'我方',source,length:'',flanges:'',clamps:'',clampRule:'manual',productionFlow:cipDuty?'0':ceil1(q),productionClass:cipDuty?'':category,cipFlow:cipDuty?ceil1(q):'',cipClass:cipDuty?category:''};
  const candidates=sizes.map(size=>({size,wall:wallLookup(size,pn)})).filter(x=>x.wall).sort((a,b)=>(a.wall.outerDiameter-2*a.wall.thickness)-(b.wall.outerDiameter-2*b.wall.thickness));
  const valid=candidates.filter(x=>pipeDutyReview({...base,size:x.size},x.wall,pipeLinks.find(p=>p.key===link))[mode].status==='reference');
  const port=pumpPortForLink(pipeLinks.find(p=>p.key===link),review),preferred=port?.dnPreference&&series==='DN'?valid.find(x=>x.size===port.size):null,selected=preferred||valid[0];
  if(port?.status==='reference'){
   if(preferred)base.source+='；规模表J90优先所选多级泵接口'+port.size+'，已按同PN内径核对生产限速；'+port.sources.join(' / ')+'；不代表接头/密封面及CIP适用已确认';
   else{base.source+='；泵口参考'+port.size+'，尺寸系列/连接型式或同PN限速不支持直接采用，变径连接待确认';pending.push(link+'所选泵口'+port.size+'不能据当前同系列同PN工况直接连接；不猜变径件、转接规格或数量');}
  }
  if(!selected){pending.push(link+'原表中无满足流速的同系列同PN管径');continue;}
  let serial=1;while(pipes.some(p=>p.id==='case'+String(serial).padStart(2,'0')))serial++;const item={...base,id:'case'+String(serial).padStart(2,'0'),size:selected.size};pipes.push(item);changes.push({link,size:selected.size,pressure:pn,wall:selected.wall.thickness,source:base.source});
 }
 return{pipes:{version:1,pipes,interfaces:original.interfaces},changes,pending:[...pending,'仅补齐明确的内部生产管段；CIP实际工况、客户接口、实际长度、法兰基数6/8及厂家相容性仍待确认']};
}

// Recompute only untouched automatic rows. Any manual edit releases the row from linking.
export function refreshCasePipes(values,review,previous=[],allowCipSupply=true,context={}){
 const original=normalizePiping(review.pipeDetails),same=(a,b)=>JSON.stringify(normalizePiping({version:1,pipes:[a],interfaces:[]}).pipes[0])===JSON.stringify(normalizePiping({version:1,pipes:[b],interfaces:[]}).pipes[0]);
 const linked=original.pipes.filter(p=>previous.some(old=>old.id===p.id&&same(p,old)));
 const retained=original.pipes.filter(p=>!linked.includes(p));
 const plan=casePipePlan(values,{...review,pipeDetails:JSON.stringify({...original,pipes:retained})},allowCipSupply,context);
 for(const row of plan.pipes.pipes){const old=linked.find(p=>p.link===row.link);if(old)row.id=old.id;}
 // IDs reused for old rows must not collide with newly allocated IDs.
 const ids=new Set();for(const row of plan.pipes.pipes){if(ids.has(row.id)){let n=1;while(ids.has('case'+String(n).padStart(2,'0'))||plan.pipes.pipes.some(p=>p!==row&&p.id==='case'+String(n).padStart(2,'0')))n++;row.id='case'+String(n).padStart(2,'0');}ids.add(row.id);}
 const generated=plan.pipes.pipes.filter(p=>!retained.some(old=>old.id===p.id&&same(p,old)));
 return{...plan,generated};
}

// Missing choices use only a reproducible reference from the original calculation
// table and a sufficient existing pressure-table row. Never extrapolate a wall
// thickness or cross size families; an inferred PN is a reference, not approval.
// Explicit settings and manually edited segments always take precedence.
export function resolveCasePipes(values={},review={},previous=[],notes={},autoEnabled=false,context={}){
 const settings={...review},derived=[],missing=[];
 const existing=normalizePiping(review.pipeDetails);
 // Older UI versions saved pipeDetails but dropped the automatic snapshots.
 // Recover only marked rows that exactly reproduce under the current inputs.
 // Measurements, manual edits, imported rows and unmatched legacy rows remain
 // untouched. Do not trust a marker alone to overwrite someone's pipe record.
 if(existing.pipes.length&&!previous.length&&existing.pipes.some(p=>p.source.startsWith('自动参考选径；'))){
  const expected=resolveCasePipes(values,{...review,pipeDetails:JSON.stringify({...existing,pipes:[]})},[],notes,false,context);
  const same=(a,b)=>JSON.stringify(normalizePiping({pipes:[{...a,id:'compare'}],interfaces:[]}).pipes[0])===JSON.stringify(normalizePiping({pipes:[{...b,id:'compare'}],interfaces:[]}).pipes[0]);
  previous=existing.pipes.filter(p=>p.source.startsWith('自动参考选径；')&&expected.generated.some(g=>same(p,g)));
 }
 if(existing.pipes.length&&!previous.length&&!autoEnabled&&!present(review.casePipeSeries)&&!present(review.casePipePressure))return{pipes:existing,review:{...review},generated:[],autoEnabled:false,changes:[],derived,missing,pending:['已有手填或导入管段按原值联动，不混入其他系列的自动管段'],status:'preserved',engineeringApproved:false};
 if(!present(settings.casePipeSeries)){
  if(sizingBasis.sizes.length&&sizingBasis.sizes.every(row=>/^DN\d+$/.test(row.size))){settings.casePipeSeries='DN';derived.push('尺寸系列按规模计算表原有DN流速核算系列');}
  else missing.push('原表尺寸系列不唯一，不能自动代选');
 }
 if(!present(settings.casePipePressure)){
  const pressure=num(values.F14),grades=[...new Set(pipeBasis.rows.map(row=>row.pressure))].filter(p=>/^PN\d+(?:\.\d+)?$/.test(p)).sort((a,b)=>Number(a.slice(2))-Number(b.slice(2))),pn=pressure>0?grades.find(p=>Number(p.slice(2))>=pressure):null;
  if(pn){settings.casePipePressure=pn;derived.push('按原壁厚表已有额定等级筛选不低于模块设计上限'+pressure+'bar的最小参考等级'+pn+'，仅同等级查壁厚，不代表各区实际运行压力或厂家温压适用已确认');}
  else missing.push('原表没有覆盖该设计压力的额定等级，管径及壁厚待确认；不外推或提高至表外等级');
 }
 // UI holds the option "其他" plus a scoped note; the backend already resolves
 // that note. Feed the same explicit steel grade to both without changing the
 // stored selection. No fuzzy matching or duplex/plastic wall-table borrowing.
 const materialValues={...values};
 for(const key of ['F23','F24','F25']){
  const raw=String(values[key]==='其他'?notes[key]||'':values[key]||'').trim();
  const match=raw.match(/^(?:(?:SUS|SS|不锈钢)\s*)?(304|316L?)$/i);
  materialValues[key]=match?match[1].toUpperCase():raw;
 }
 const plan=refreshCasePipes(materialValues,settings,previous,present(review.casePipePressure),context);
 const unsupported=plan.generated.filter(pipe=>!['304','316','316L'].includes(pipe.material));
 for(const pipe of unsupported)missing.push(pipe.link+'缺少该材质对应的壁厚适用依据，不套用金属管表');
 plan.pipes.pipes=plan.pipes.pipes.filter(pipe=>!unsupported.includes(pipe));plan.generated=plan.generated.filter(pipe=>!unsupported.includes(pipe));
 if(derived.length)for(const pipe of plan.generated)pipe.source='自动参考选径；'+pipe.source+'；'+derived.join('；');
 const original=normalizePiping(review.pipeDetails),resolved={...review};
 if(plan.pipes.pipes.length||original.pipes.length||original.interfaces.length||previous.length)resolved.pipeDetails=JSON.stringify(plan.pipes);
 const complete=plan.pipes.pipes.length>0&&plan.pending.length===1&&plan.pending[0].startsWith('仅补齐明确')&&!missing.length;
 return {...plan,autoEnabled:autoEnabled===true||previous.length>0||plan.generated.length>0,review:resolved,derived,missing,pending:[...missing,...plan.pending],status:complete?'reference':'pending',engineeringApproved:false};
}
