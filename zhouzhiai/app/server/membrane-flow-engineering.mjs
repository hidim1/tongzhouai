import {suctionDuty} from './membrane-suction-duty.mjs';
import {sharedFeedCleaningEvidence} from '../shared/membrane-case-workflow.mjs';
import {pumpPortForLink} from '../shared/membrane-pump-ports.mjs';
import {evaluateGuidelineSelection} from '../shared/membrane-guideline-selection.mjs';
import {pumpManual as manual,identifyPump,pumpCandidates,interpolatePump} from './membrane-pump-evidence.mjs';
import {knownPipeDesign,cipFlowsAgree} from '../shared/membrane-known-rules.mjs';
import {classifyEngineeringGaps} from './membrane-flow-gaps.mjs';
import {cipSourceKeys,engineeringFields,normalizeEngineeringInputs} from '../shared/membrane-flow-engineering.mjs';
import {coilModelSelection} from '../shared/membrane-coil-selection.mjs';
import {currentCipBalance,matchingCip} from './membrane-common-duty.mjs';
import {verifiedDuty,scopedDutyResult} from './membrane-exclusive-duty.mjs';
import {pipeDutyReview,pipeLinks,boundaryDirectionConflict} from '../shared/membrane-piping.mjs';
import {pumpNpshReference} from './membrane-pump-npsh.mjs';
import {evaluateCoilSelection,feedSelectionDemand,selectionEngineeringKeys} from '../shared/membrane-selection-engine.mjs';

const f=(e,k)=>e.facts.find(f=>f.document===e.primary&&f.key===k&&f.usable);
const numeric=v=>v!==undefined&&v!==null&&v!==''&&Number.isFinite(Number(v))?Number(v):null;
const calc=(n,fn)=>n.every(v=>v!==null)?fn(...n):null;
export function auditEngineering(e,raw={}){
 const inputs=normalizeEngineeringInputs(raw),inputSources={},n=k=>numeric(inputs[k]),p=k=>numeric(f(e,k)?.value),checks=[],candidates=[];
 const row=(id,area,label,value,status,reason,sources=[])=>checks.push({id,area,label,value:value??null,status,reason,sources});
 const assess=(id,area,label,value,ok,reason,sources=[])=>row(id,area,label,value,value===null?'pending':ok?'pass':'fail',reason,sources);
 for(const key of new Set([...cipSourceKeys,...selectionEngineeringKeys])){const declared=f(e,key);if(!declared)continue;const value=normalizeEngineeringInputs({[key]:String(declared.value)})[key];inputSources[key]={source:declared.source,document:e.primary,factId:declared.id};const same=engineeringFields.find(f=>f.key===key)?.type==='number'?numeric(inputs[key])===numeric(value):inputs[key]===value;if(inputs[key]!==undefined&&!same)row('source-conflict-'+key,'输入核对',key+'两处工况依据',null,'fail','步骤一模块与本轮核对栏不同；需统一依据，不以较小工况放行。');else if(inputs[key]===undefined)inputs[key]=value;}
 const selectionValues=Object.fromEntries(e.facts.filter(f=>f.document===e.primary&&f.usable&&f.key!=='pipeDetails').map(f=>[f.key,f.value])),selectionInputs={...selectionValues,...e.projectEquipment?.selectionInputs,pipeDetails:e.projectEquipment?.piping?.inputs,...Object.fromEntries(selectionEngineeringKeys.filter(k=>inputs[k]!==undefined).map(k=>[k,inputs[k]]))};
 const selectionReview=evaluateCoilSelection(selectionValues,selectionInputs,{}, {caseLinks:e.projectEquipment?.savedReviewInputs?.caseLinks,standardName:e.projectContext?.standardName||e.projectEquipment?.savedReviewInputs?.standardName});
 const guidelineSelection=evaluateGuidelineSelection(e.projectEquipment?.moduleType||'卷式纳滤',selectionValues,selectionInputs);
 for(const conflict of guidelineSelection.hardConflicts)row('guideline-'+conflict.id,'准则选型',conflict.label,conflict.value,'fail',conflict.reason,[conflict.source]);
 for(const conflict of selectionReview.hardConflicts)row('selection-'+conflict.id,'选型规则',conflict.label,conflict.value,'fail',conflict.reason,[conflict.source]);
 // Prior valid workbooks may contain an older cached duty result. Recheck their raw
 // declared inputs against today's canonical link, without altering the original ledger.
 for(const id of e.projectEquipment?.piping?.cipHeaderConflicts||[])row('cip-header-conflict-'+id,'管路选型',id+' 清洗总管',null,'fail','管段明填清洗流量或类别与本项目闭合通路冲突。保留原输入，请核对后重新生成。');
 const balance=currentCipBalance(e.projectEquipment,selectionValues,inputs,checks);
 for(const pipe of e.projectEquipment?.piping?.pipes||[]){if(!pipe.graphPresent||!pipe.dutyReview?.cip?.fromCircuit&&!['productionFlow','productionClass','cipFlow','cipClass'].some(k=>pipe[k]))continue;const duty=pipeDutyReview(pipe,pipe.wall||null,pipeLinks.find(l=>l.key===pipe.link)||false);
  const scope=verifiedDuty(pipe,e.projectEquipment,selectionValues);
  if(scope)duty[scope.mode]=scopedDutyResult(duty[scope.mode],scope);
  if(pipe.dutyReview?.cip?.fromCircuit){
   const current=matchingCip(pipe,balance);
   if(current&&!scope)duty.cip=current;
   else row('cip-circuit-'+pipe.id,'管路选型',pipe.id+' 共用清洗工况',null,'fail','清洗条件与规模表中的管段核算不一致，请核实并重新生成。');
  }
  for(const [mode,label]of [['production','生产'],['cip','CIP']]){const r=duty[mode];row('pipe-duty-'+pipe.id+'-'+mode,'管路选型',pipe.id+' '+label+'工况流速',r.velocity,['over-limit','class-mismatch'].includes(r.status)?'fail':r.status==='pending'?'pending':'reference',r.inactiveByDesign?r.reason:r.reason+'；流量 '+(r.flow??'待确认')+'m³/h；所选尺寸内径 '+(r.innerDiameter??'待确认')+'mm；原表上限 '+(r.limit??'待确认')+'m/s；类别适用性仍须工程确认。',r.sources);checks.at(-1).pipeDuty={pipeId:pipe.id,mode,...r};}}
 // Recheck the declared direction even in files generated before the interface check.
 for(const item of e.projectEquipment?.piping?.interfaces||[]){
  const conflict=boundaryDirectionConflict(item);
  if(conflict)row('boundary-direction-'+item.id,'管路接口',item.id+' 客户接口介质方向',item.direction,'fail',conflict,[item.source].filter(Boolean));
 }
 // J90 pump-port priority is a separate interface check, never a waiver of
 // velocity, PN, material or CIP checks. Do not invent reducers or fitting counts.
 for(const pipe of e.projectEquipment?.piping?.pipes||[]){
  if(!pipe.graphPresent)continue;
  const link=pipeLinks.find(l=>l.key===pipe.link),port=pumpPortForLink(link,selectionValues);if(!port)continue;
  const same=port.dnPreference&&pipe.size===port.size,duty=pipeDutyReview(pipe,pipe.wall||null,link),ready=same&&duty.production.status==='reference';
  row('pump-port-'+pipe.id,'泵接口',pipe.id+'与所选多级泵接口',port.size,ready?'reference':'pending',port.status!=='reference'?port.reason:same?'所填管径与手册泵口同标称DN；同PN壁厚及生产限速分别核对，实际法兰制式/密封面、介质温压、CIP及厂家连接仍待确认。':'手册泵口'+port.size+'与管段'+(pipe.size||'待确认')+'不能认作直接同口连接；保留所填管径，变径/转接及水力适用待确认，不新增或猜数量。',['规模计算表!J90',...port.sources]);
  checks.at(-1).pumpPort={pipeId:pipe.id,...port,selectedPipeSize:pipe.size,sameNominalDn:!!same,productionDutyStatus:duty.production.status,engineeringApproved:false};
 }
 for(const entry of e.projectEquipment?.entries||[])if(entry.connectionCheck?.status==='pending')row('part-connection-'+entry.key,'部件接口',entry.name+'连接尺寸',null,'pending',entry.connectionCheck.reason,entry.connectionCheck.sources.map(s=>s.source));
 for(const k of ['cipFlow','cipHoldUp','density','npshPb','housingPermeateId','housingPermeatePorts','housingFeedId','housingRetentateId','housingFeedPorts','housingRetentatePorts','housingRating'])if(n(k)===0)row('invalid-'+k,'输入核对',k,0,'fail','此物理量必须大于0；缺资料应留空，不能以0代替。');
 for(const key of ['housingPermeatePorts','housingFeedPorts','housingRetentatePorts'])if(n(key)!==null&&!Number.isInteger(n(key)))row('invalid-port-count-'+key,'输入核对',key,n(key),'fail','实际接口数量必须为正整数。');
 const shells=p('shells'),cores=p('cores'),area=p('F11'),elements=calc([shells,cores],(a,b)=>a*b),totalArea=calc([elements,area],(a,b)=>a*b),designP=p('F14');
 const model=f(e,'F10')?.value||'',qs=n('cipFlow'),hold=n('cipHoldUp'),flux=n('cipWaterFlux'),providedQp=n('cipPermeateFlow'),qp=providedQp??calc([flux,totalArea],(a,b)=>a*b/1000),turnover=calc([qs,hold],(q,v)=>v>0?q/v:null),cf=calc([qs,qp],(q,r)=>q>r?q/(q-r):null);
 const passage=inputs.stoppedBoosterPassage;
 const passageDenied=passage==='已确认不可以';
 const passageConfirmed=passage==='已确认可以'||passageDenied;
 const cipComplete=!!inputs.basis&&[qs,hold,qp,n('cipFeedHead'),n('cipLoopHead'),n('cipTmp'),n('cipTmpLimit')].every(v=>v!==null)&&passageConfirmed;
 row('cip-conditions','清洗水力','清洗工况资料',null,cipComplete?'reference':'pending',inputs.basis?'已记录填写依据；尚需核实它确为该清洗运行点，不能由额定生产流量代替。':'缺实际清洗供液、持液量与纯水通量；不将共用泵生产额定值当清洗运行值。',['研发准则正文7–10页']);
 row('cip-flow-estimate','清洗水力','准则估算清洗供液量（非实测）',selectionReview.caseDesign?.cleaning.applicableFlow??selectionReview.caseDesign?.cleaning.estimatedFlow,'reference','中大型适用时：膜支数×0.05m³/支×20次/h；本次估算依据：'+(selectionReview.caseDesign?.cleaning.method||'适用范围待确认')+'。不写入实际CIP工况，不据此判置换或清洗合格。',['研发准则正文8页','实操案例清洗流量行']);
 row('cip-estimate','清洗水力','准则估算持液量（非实测）',calc([elements],v=>v*.05),'reference','仅膜芯数×50L参考，管道和设备实际持液量另核实，不据此自动判定置换合格。',['研发准则正文7–10页']);
 assess('cip-turnover','清洗水力','每小时清洗液置换次数',turnover,turnover>=20,'要求至少20次/h（3分钟一次），必须采用实际清洗供液与实际参与持液量。',['研发准则正文8页']);
 assess('cip-return','清洗水力','清洗浓液回流量',calc([qs,qp],(a,b)=>a-b),qs!==null&&qp!==null&&qs>qp,'实际供液必须大于透析量，才有正的浓液回流；不允许以零流量冒充缺失值。',['研发准则正文8页']);
 assess('cip-cf','清洗水力','清洗浓缩倍数',cf,cf!==null&&cf<=2,'按Q供/(Q供−Q透析)核对≤2；透析量须来自该清洗压力的纯水通量/实测，不用生产通量。本项用于常规CIP清洗设计，不用于独立纯水通量测试。',['研发准则正文8页']);
 if(qs!==null&&qp!==null&&qs<=qp)row('cip-impossible','清洗水力','清洗流量关系',null,'fail','清洗透析量不小于供液量，物料平衡不能闭合。');
 if(providedQp!==null&&flux!==null&&totalArea!==null){
  const calculated=flux*totalArea/1000,difference=Math.abs(providedQp-calculated);
  assess('cip-flow-consistency','清洗水力','实测透析量与纯水通量折算差值',difference,cipFlowsAgree(providedQp,calculated),'两项独立填写的数据应一致，允许显示精度差0.1m³/h。');
 }
 assess('cip-feed-head','清洗水力','清洗供液泵工况扬程',n('cipFeedHead'),n('cipFeedHead')>=30,'准则带内循环卷式膜清洗供液泵参考至少30m；实际路径损失、跨膜压差仍须核对。',['研发准则正文7–8页']);
 // A separate drawing limitation (e.g. filter count) must not erase an explicit shared duty.
 const arrangement=f(e,'C24')?.value,intro=f(e,'labProcess')?.value;
 const sharedFeed=arrangement!=='需要'&&(intro?arrangement==='不需要'&&sharedFeedCleaningEvidence(intro).confirmed:e.projectEquipment?.profile==='industrial-coil-batch-one-loop');
 const conflictingDuty=checks.some(c=>['source-conflict-cipFlow','source-conflict-cipFeedHead'].includes(c.id));
 const ambiguousAllocation=(f(e,'pump0Count')&&p('pump0Count')!==1)||p('pump5Count')>0;
 const blockedDuty=conflictingDuty||ambiguousAllocation||qs===0||n('cipFeedHead')===0;
 const cipDuty={mode:'cip',q:qs,head:n('cipFeedHead')};
 const bothPoints=sharedFeed&&!blockedDuty&&qs>0&&cipDuty.head>0;
 const feedNote=conflictingDuty?'清洗流量或扬程的两处数据不一致，统一后再核对。':ambiguousAllocation?'请核实共泵配置和每台泵的清洗运行点。':blockedDuty?'清洗流量和扬程须大于零。':bothPoints?'按同一型号分别核对生产和清洗运行点。':'仅筛生产运行点，清洗流量或扬程待确认。';
 if(sharedFeed){
  const chosen=f(e,'pump0Model')?.value||'',identity=identifyPump(chosen,f(e,'pump0Connection')?.value||''),requiredHead=n('cipFeedHead'),head=bothPoints&&identity.entry?interpolatePump(identity.entry.points,qs):null;
  row('cip-feed-curve','清洗水力','共用进料泵清洗Q-H对照',head,head===null||requiredHead===null?'pending':head>=requiredHead?'pass':'fail',feedNote+'仅将明确填写的同一CIP供液流量与所需扬程对照已选进料泵手册曲线，不借生产运行点。'+(identity.entry?'手册为20℃不含空气清水、'+identity.rpm+'rpm；表内插值，不外推，实际药液/温度/转速与厂家适用性仍待确认。':identity.reason),['研发准则正文5、7–8页','实操案例：共用泵兼顾生产与清洗',manual.source+' '+(identity.sourcePage||manual.page)]);
  checks.at(-1).pumpDuty={pumpIndex:0,mode:'cip',model:chosen||null,flow:blockedDuty?null:qs,requiredHead:blockedDuty?null:requiredHead,availableHead:head,unit:'m',sourceSHA256:manual.sha256,inputSources,engineeringApproved:false};
 }
 assess('cip-loop-head','清洗水力','清洗循环泵工况扬程',n('cipLoopHead'),n('cipLoopHead')>=30,'清洗透析监测工况要求循环泵至少30m；生产选型的5m×壳芯数+5m规则独立保留。',['研发准则正文7–8页','用户答疑：循环泵选型余量+5m']);
 assess('cip-tmp','清洗水力','清洗跨膜压差对厂家上限的余量',calc([n('cipTmpLimit'),n('cipTmp')],(a,b)=>a-b),n('cipTmpLimit')!==null&&n('cipTmpLimit')>0&&n('cipTmp')!==null&&n('cipTmp')>=0&&n('cipTmp')<=n('cipTmpLimit'),'缺厂家允许值或实际跨膜压差时待确认，不把泵扬程简单相加当实际TMP。');
 let passageReason='缺停机过流、止回结构及路径阻力证据，需核实清洗通道。';
 if(passageDenied)passageReason='已确认停机增压泵不能过流，当前清洗路径无法贯通。请复核经工程确认的清洗路径后重新绘图。';
 else if(passageConfirmed)passageReason='已填可过流，仍需厂家停机过流能力及该路径阻力依据。';
 row('cip-pass','清洗水力','CIP途经停机增压泵',passageConfirmed?passage:null,passageDenied?'fail':'pending',passageReason,['工艺图清洗路径','泵厂家停机过流资料']);
 const selectedCoil=coilModelSelection(model),recommended=selectedCoil.recommended;
 assess('loop-flow','泵选型','已填单壳循环量对所选流道推荐值',recommended===null?null:p('loopFlowA'),p('loopFlowA')!==null&&p('loopFlowA')>=recommended&&p('loopFlowA')<=selectedCoil.maximum,recommended===null?'膜型号/流道未唯一匹配准则表，循环量待确认，不套用其他型号。':`${selectedCoil.channel}，${selectedCoil.form}推荐${recommended}、上限${selectedCoil.maximum}m³/h；按实际物性及厂家条件另核。`,[selectedCoil.source.flow,'用户答疑二']);
 assess('loop-head','泵选型','循环泵生产选型最小扬程',calc([cores],a=>a*5+5),p('pump3Head')!==null&&cores!==null&&p('pump3Head')>=cores*5+5,'按单支膜壳装芯数×5+5m；缺实际选型扬程时仍待核实。',['用户答疑一','实操案例']);
 if(p('pump3Head')===null)checks.find(c=>c.id==='loop-head').status='pending';
 const minBooster=calc([n('productionPressure'),n('density'),p('pump0Head'),p('pump3Head')],(bar,rho,feed,loop)=>rho>0?Math.max(0,bar*100000/(rho*9.80665)-feed-loop):null);
 const feedDemand=feedSelectionDemand(selectionValues,selectionInputs),average4=feedDemand.average,initial2=calc([p('twofoldFlux'),totalArea],(a,b)=>a*b/1000*2);
 if(selectionValues.C8==='批次式'){
 if(designP!==null&&designP>40)row('feed-average4','泵选型','中低压平均通量倍数分支',null,'not-applicable','>40bar批次按浓缩2倍点通量×2校验，不将中低压分支列为缺资料。',['研发准则正文5–6页']);
 else{ assess('feed-average4','泵选型','按平均通量'+(feedDemand.factor??'待确认')+'倍的供液需求',average4,p('pump0Flow')!==null&&average4!==null&&p('pump0Flow')>=average4,'按本模块明确系数核对，未另选时沿用原计算书4倍；仅适用于对应批次工况，不以旧缓存放行。',['研发准则正文5–6页','规模表平均通量行']);if(p('pump0Flow')===null&&average4!==null)checks.at(-1).status='pending';}

 assess('feed-initial2','泵选型','浓缩2倍点通量×2的供液需求',initial2,p('pump0Flow')!==null&&initial2!==null&&p('pump0Flow')>=initial2,'该点通量必须来自实验，不用工程设计通量替代。',['研发准则正文5页','实操案例']);if(p('pump0Flow')===null&&initial2!==null)checks.at(-1).status='pending';
 }else row('feed-continuous','泵选型','连续式生产供液需求',selectionReview.caseDesign?.netFlows.feed??null,'reference','按总进料量和设计工作时间折算，不使用批次平均通量倍数。兼反洗/清洗运行点另核。',['研发准则正文6页']);
 const series=!!(e.projectContext?.standardName||e.projectEquipment?.savedReviewInputs?.standardName)&&p('pump2Count')===1;
 const boostHead=series?calc([p('pump1Head'),p('pump2Head')],(a,b)=>a+b):p('pump1Head');
 assess('booster-duty','泵选型','由实际工作压力核算增压泵扬程',minBooster,boostHead!==null&&minBooster!==null&&boostHead>=minBooster,'运行压力和密度缺失时待确认；40bar等设计最高压力不自动作为运行压力。',['研发准则正文6页']);if(boostHead===null&&minBooster!==null)checks.find(c=>c.id==='booster-duty').status='pending';
 const configuredExtra=[[2,'增压泵2'],[4,'循环泵2'],[5,'清洗泵'],[6,'补水泵']].filter(([i])=>p('pump'+i+'Count')!==0&&['Flow','Head','Model'].some(k=>f(e,'pump'+i+k))).map(([i,title])=>[i,title,'pump'+i+'CasingPressure']);
 for(const [i,title,pressureKey]of [[0,'进料泵','feedCasingPressure'],[1,'增压泵','boostCasingPressure'],[3,'循环泵','loopCasingPressure'],...configuredExtra]){
  const q=p('pump'+i+'Flow'),head=p('pump'+i+'Head'),chosen=f(e,'pump'+i+'Model')?.value||'',power=p('pump'+i+'Power'),identity=identifyPump(chosen,f(e,'pump'+i+'Connection')?.value||''),entry=identity.entry;
  if(identity.portReference?.connectionUnavailable)row('pump-'+i+'-connection','泵接口',title+'型号与连接形式',f(e,'pump'+i+'Connection')?.value||null,'fail',identity.portReference.reason,identity.portReference.sources);
  const shared=i===0&&sharedFeed;
  const options=shared&&blockedDuty?[]:pumpCandidates(q,head,{duties:shared&&bothPoints?[cipDuty]:[],requiredPressure:n(pressureKey)??p('pump'+i+'CasingPressure'),connection:f(e,'pump'+i+'Connection')?.value||''});candidates.push({pumpIndex:i,title,...(shared?{dutyScope:blockedDuty?'pending':bothPoints?'production-and-cip':'production-only',dutyNote:feedNote}:{}),selectedModel:chosen||null,modelEvidence:{...identity,entry:undefined},options,npshReference:pumpNpshReference(chosen,q)});
  const h=entry&&q!==null?interpolatePump(entry.points,q):null;
  assess('pump-'+i+'-curve','泵选型',title+'所填型号Q-H对照',h,head!==null&&h!==null&&h>=head,identity.reason+(entry?' 曲线工况为20℃不含空气清水、'+identity.rpm+'rpm；不外推，不等于实料变频点选型通过。':''),[manual.source+' '+(identity.sourcePage||manual.handbookFamilies[identity.family]||manual.page)]);
  if(head===null&&h!==null)checks.at(-1).status='pending';
  const density=n('density'),source=f(e,'pump'+i+'Source')?.value;
  const hydraulicKw=q>0&&head>0&&density>0?density*9.80665*(q/3600)*head/1000:null;
  const impossible=power!==null&&(power<=0||hydraulicKw!==null&&power<hydraulicKw);
  const basis=String(source??'').trim(),hasBasis=!!basis&&!/^(待确认|待填写|待补充|未知|未提供|无|[-—/]+)$/.test(basis);
  const documented=q>0&&head>0&&power>0&&hasBasis;
  // Compare the exact handbook configuration only. Never write a reference into project power.
  const standard=entry&&!identity.portReference?.connectionUnavailable&&entry.motorRatedKw>0
   ?{model:identity.prefix+entry.model,ratedKw:entry.motorRatedKw,source:manual.source,sourcePage:entry.sourcePage,sha256:manual.sha256}:null;
  const differs=!!standard&&power>0&&power!==standard.ratedKw;
  const note=standard?' 南方手册同型号'+standard.model+'标配电机'+standard.ratedKw+' kW，仅对照额定值，实际耗功另核。'+
   (differs?'项目填写'+power+' kW，与标配不同。保留项目值，请核实厂家、功率口径及特殊配置依据。':power===null?'项目配套功率待确认，不自动代填。':''):'';
  row('pump-'+i+'-duty-power','泵选型',title+'工况扬程与配套功率',power,impossible?'fail':documented&&!differs?'reference':'pending',
   (impossible?'填写的功率非正或低于同工况水力功率，需核实流量、扬程、密度和功率口径。':documented?'已记录项目流量、扬程、功率及依据，实际运行点仍需复核。':'按同一工况核对流量、扬程、配套额定功率及依据。单凭扬程不能确定电机额定功率。')+note,
   [hasBasis?basis:'步骤一泵工况填写',...(standard?[standard.source+' '+standard.sourcePage]:[])]);
  checks.at(-1).duty={flowM3h:q,headM:head,ratedKw:power,hydraulicKw,hasBasis,standard,differs};
  const rating=identity.rating??null,needed=n(pressureKey)??p('pump'+i+'CasingPressure');row('pump-'+i+'-pressure','泵选型',title+'壳体耐压',rating,needed===null||rating===null?'pending':needed<=rating?'pass':'fail',identity.state==='recognized'?identity.reason+' 区段耐压不自动等同全系统最高压力；特殊订货必须另有证明。':identity.reason+' 缺对应型号壳体额定压力，不套用其他系列。',[manual.source+' PDF5 / 正文4–5页']);
  const storedNeeded=p('pump'+i+'CasingPressure');if(n(pressureKey)!==null&&storedNeeded!==null&&n(pressureKey)!==storedNeeded)row('pump-'+i+'-pressure-conflict','泵选型',title+'两处所需耐压依据',null,'fail','步骤一模块填写值与本次核对栏不同；需统一依据，不能以较小值放行。');
  if([1,2,3,4].includes(i)&&needed!==null&&n('productionPressure')!==null&&needed<n('productionPressure'))row('pump-'+i+'-pressure-basis','泵选型',title+'所填耐压依据',needed,'fail','所填区段所需耐压低于实际生产运行压力，不能用它放行型号。');
  row('pump-'+i+'-material','泵选型',title+'材质、物性和密封',null,'pending','已选材质要求与厂家供货材质证明不同；CDM与CDMF过流部件材料不完全相同。需完整订货型号、机封及本工况物性兼容确认，不由管路密封材质代替泵机封。',[manual.source+' PDF5–7']);
 }
 const suction=suctionDuty(n),calculatedNpsha=suction.calculated,source=[manual.source+' PDF5 / 最小进口压力'];
 if(suction.maximumLift!==null)row('pump-maximum-lift','泵选型','按最小安全余量计算的最大吸程（m）',suction.maximumLift,'reference',
  (suction.maximumLift<0?'负值表示至少需要相应的正进口水头。':'实际吸程不得超过该值。')+suction.scope,source);
 if(suction.belowVapour)row('invalid-suction-head','泵选型','吸入口有效汽蚀余量为负',calculatedNpsha,'fail','吸入条件不足。请核对液面绝对压力、液位标高、管损和汽化压力。',source);
 if(suction.difference!==null)assess('npsh-consistency','泵选型','直接填写与吸入条件计算NPSHa差值',suction.difference,!suction.disagreement,'两种同工况依据须一致，允许0.1m显示差。安全余量分别核对，任一不足均不能通过。',source);
 assess('pump-npsh','泵选型','所填工况NPSHa−NPSHr安全余量',suction.margin,suction.meets,suction.scope+'同时提供实填和计算值时，列出较小余量。'+'NPSHa可由明确的绝对液面压力、密度、静压头、吸入损失和汽化水头计算；安全余量至少0.5m。'+(candidates.some(c=>c.npshReference)?'已列所选95系列手册NPSH参考区间，仅适用图示清水/转速条件，不写入项目NPSHr，也不据此判安全裕量。':'本次所选型号或流量未匹配已接入的95系列手册参考范围；其他曲线不读图猜数。')+'本项仍只使用明确填写并确认适用泵及工况的NPSHr。',[manual.source+' PDF5']);
 checks.at(-1).suction=suction;
 const basis=e.projectContext?.designBasis||f(e,'designBasis')?.value,prodPermeate=basis==='回收率'?calc([p('C10'),p('C12'),p('C11')],(feed,r,t)=>t>0?feed*r/100/t:null):basis==='浓缩倍率'?calc([p('C10'),p('concentrationFactor'),p('C15'),p('C11')],(feed,factor,water,t)=>factor>=1&&t>0?(feed-feed/factor+water)/t:null):null;
 row('selected-basis','膜壳接口','本次膜配置设计依据',basis||null,basis?'pass':'pending',basis?'沿用当前已确认的步骤一选择，浓缩倍率/回收率不互算。':'上传两表缺明确的设计依据选择，不择一推算流量。');
 const shellPermeate=calc([prodPermeate,shells],(a,b)=>b>0?a/b:null),id=n('housingPermeateId'),ports=n('housingPermeatePorts'),vp=calc([shellPermeate,id,ports],(q,d,c)=>d>0&&c>0?q/3600/(Math.PI*(d/1000)**2/4*c):null);
 const aboveSingleOutletGuide=shellPermeate!==null && shellPermeate-1.6>4*Number.EPSILON;
 const reviewSingleOutlet=ports===1 && aboveSingleOutletGuide;
 const portLimitBasis='准则正文3页给出单壳透析量1.6m³/h的单口复核条件。';
 let portReason=portLimitBasis;
 if(shellPermeate===null)portReason+='缺设计流量或选用膜壳数量，暂不能判定。';
 else if(aboveSingleOutletGuide && ports===null)portReason+='本工况已超过该值，须核实实际单/双口布置。';
 else if(reviewSingleOutlet)portReason+='本工况已超过该值，当前填为单口。需结合膜间连接管压损和结构图核实单口可用性，或核对双口方案。';
 else if(ports>1)portReason+='本次按已填多口方案核算平均口流速，实际分流与压损需核实。';
 else portReason+='可按实际接口内径另算流速。';
 row('port-reference','膜壳接口','单壳生产透析量',shellPermeate,reviewSingleOutlet?'pending':'reference',portReason,['研发准则正文3页']);
 assess('permeate-velocity','膜壳接口','按所选设计依据核算的透析口流速',vp,vp!==null&&vp<=1.5,'按已填实际内径及数量计算，要求≤1.5m/s；不将24.4mm参考值默认当项目已选尺寸。',['研发准则正文3页']);
 for(const[k,label,flowKey,portKey]of [['housingFeedId','膜壳进料口流速','housingFeedFlow','housingFeedPorts'],['housingRetentateId','膜壳浓液口流速','housingRetentateFlow','housingRetentatePorts']])row(k,'膜壳接口',label,calc([n(flowKey),n(k),n(portKey)],(q,d,count)=>d>0&&count>0?q/3600/(Math.PI*(d/1000)**2/4*count):null),'pending','必须使用所核对工况单壳总流量、实际内径和接口数量；不默认单口，不把推荐循环量当实际口流量。允许流速/压损和接口图仍须厂家确认。');
 assess('housing-pressure','膜壳接口','膜壳额定耐压对设计最高压力的余量',calc([n('housingRating'),designP],(a,b)=>a-b),n('housingRating')!==null&&designP!==null&&n('housingRating')>=designP,'额定压力需厂家图纸证明，并核对温度和接口；未输入不填默认值。');
 row('housing-drawing','膜壳接口','膜壳接口图纸与端口形式',null,'pending',inputs.housingBasis?'已记录版本：'+inputs.housingBasis+'；仍需逐口核实进/浓/透析及排气连接形式、数量和压力等级。':'缺厂家口径、数量、接口形式、温度降额和压力等级图纸；CAD只标汇总支路，不冒充制造口图。');
 const semiAutomatic=f(e,'C20')?.value==='触摸屏半自动';
 const interlocks=[
  {id:'IL-01',cause:'CIP罐低液位/供液中断',signals:['cipLevel'],effect:'禁止启动共用泵；运行中停供液相关泵，防止干转。',setting:n('cipLowLevelTrip'),unit:'%',source:'研发准则CIP回路；干转防护待厂家/联锁表确认'},
  {id:'IL-02',cause:'膜组入口高压',signals:['memInPI'],effect:'停止增压并禁止自动重启；相关泵停机次序与泄压通道需工程确认。',setting:n('highPressureTrip'),unit:'bar',source:'设备设计耐压；正式联锁阈值待确认'},
  {id:'IL-03',cause:'生产/CIP切换',signals:['memInPI','memOutPI','retFeed','retCip','perProduct','perCip','feedSelect','cipSelect'],effect:semiAutomatic?'泵停并确认压力允许后，由操作人员就地切换并核对阀位。阀位检测和启动联锁须工程确认。':'泵停与压力允许后再切换；阀位反馈正确才允许对应模式启动。',setting:n('switchPressureLimit'),unit:'bar',source:'工艺模式隔离与原图切换回路'},
  {id:'IL-04',cause:semiAutomatic?'断电/急停':'断电/急停/气源故障',signals:['perCheck','retCV','feedSelect','cipSelect'],effect:semiAutomatic?'核对泵停机及重新启动条件、手动阀位、止回防虹吸和安全泄压路径。':'泵失能且不自动重启；阀门失电位、止回防虹吸及安全泄压路径逐项确认，不默认全部关阀。',setting:null,unit:'',source:'研发准则正文32、37页'},
  {id:'IL-05',cause:'膜压差/吸入压力异常或循环流量不足',signals:['memInPI','memOutPI'],effect:'报警及泵停机逻辑待厂家膜压降、NPSH、最低循环量和测量方案共同确认。',setting:null,unit:'',source:'膜/泵厂家允许条件；不得用总设计压力代替报警值'}
 ].map(r=>({...r,status:'pending',verification:(inputs.interlockBasis?'记录依据：'+inputs.interlockBasis+'；':'仅因果关系核对提案；')+(semiAutomatic?'联锁表、I/O、就地操作确认及见证试验待核实。':inputs.interlockBasis?'实际I/O、阀失电位、动作次序及见证试验仍待确认。':'缺已批准联锁表、I/O、阀失电位和实测验证。')}));
 assess('trip-pressure','联锁','高压停机值与设计最高压力的余量',calc([designP,n('highPressureTrip')],(a,b)=>a-b),n('highPressureTrip')!==null&&n('highPressureTrip')>0&&designP!==null&&n('highPressureTrip')<designP,'阈值需低于设计最高压力，但满足数值关系仍不等于阈值已批准。');
 if(n('cipLowLevelTrip')!==null)assess('trip-level','联锁','CIP低液位停机值范围',n('cipLowLevelTrip'),n('cipLowLevelTrip')>0&&n('cipLowLevelTrip')<100,'数值须处于0–100%之间；实际罐形、泵吸入口和传感器校准仍待确认。');
 row('interlock-validation','联锁','I/O、失电位及动作验证',null,'pending','联锁矩阵只用于工艺设计核对，不输出PLC控制程序，不声称急停或安全完整性已验证。');
 // Handbook comparisons concern a particular supplier at catalogue conditions.
 // They cannot accept or reject the project's independently specified duty.
 for(const check of checks){
  if(/^pump-\d+-curve$/.test(check.id))check.blocking=false;
 }
 const counts=checks.reduce((a,c)=>(a[c.status]=(a[c.status]||0)+1,a),{});
 const gapReview=classifyEngineeringGaps({e,inputs,checks,candidates,calculatedNpsha});
 const knownValues=Object.fromEntries(e.facts.filter(f=>f.document===e.primary&&f.usable&&f.key!=='pipeDetails').map(f=>[f.key,f.value]));const knownRules=e.projectEquipment?.knownRules?{...e.projectEquipment.knownRules,pipes:knownPipeDesign(knownValues,{...knownValues,designBasis:e.projectContext?.designBasis,...inputs},e.projectEquipment.moduleType)}:null;
 return {knownRules,selectionReview,guidelineSelection,revision:'engineering-checks-20261204-v19-suction',inputs,inputSources,checks,candidates,interlocks,counts,gapReview,sourceObservations:e.sourceObservations||[],derived:{npsha:calculatedNpsha,source:'液面绝对压力/(密度×g)+静压头−吸入损失−汽化水头；输入不全保持空'},hasFailures:checks.some(c=>c.status==='fail'&&c.blocking!==false),engineeringApproved:false,sourceManual:{title:manual.source,sha256:manual.sha256,page:manual.page},scope:'核对算术、资料边界、型号曲线和设计因果；资料不足保留null/待确认。'};
}
