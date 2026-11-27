import {reviewMembraneCounts} from './membrane-count-review.mjs';
import {analyzeStepOneFile} from './membrane-step-one-files.mjs';
import {readScaleEvidence,fingerprint} from './membrane-bom-evidence.mjs';
import ExcelJS from 'exceljs';import {flowFormulaValue} from './membrane-flow-formula.mjs';
export const FLOW_REVISION='coil-flow-sources-engineering-v35-valve-duty';
const materialKeys=new Set(['F19','F21','F22','F23','F24','F25','F26']);
const permitted=r=>r.scope==='node'||r.scope==='review'&&!/^bom/.test(r.key)||r.scope==='global'&&['C7','C8','C9','rawTankCount','C19','C20','C24','C25','C28','F19','F20','F21','F22','F23','F24','F25','F26','F29','labPrevious','labProcess','labFilter','labChannel','labDensity','labViscosity','labConductivity'].includes(r.key);
const clean=s=>String(s).replace(/[\u0000-\u0008\u000b-\u001f]/g,'').slice(0,1200);
export async function readFlowSources(proposal,scale,primary='scale',inputKeys=null,projectContext=null,{check=()=>{}}={}){
 if(!['proposal','scale'].includes(primary))throw Error('请选择主要绘图依据');
 // Yield between workbook phases so cancel/deadline requests can stop further parsing.
 const checkpoint=async()=>{await new Promise(resolve=>setImmediate(resolve));check();};
 await checkpoint();
 const facts=[],analyses={};for(const[kind,bytes]of [['proposal',proposal],['scale',scale]]){
  const a=await analyzeStepOneFile(bytes,kind);await checkpoint();analyses[kind]=a;
  if(a.routeTypes.some(t=>!['卷式纳滤','卷式反渗透'].includes(t))||new Set(a.records.filter(r=>['node','review'].includes(r.scope)).map(r=>r.index)).size>1)throw Error('本轮仅支持单个卷式压力膜工艺，请分别导出各模块的两表');
  for(const r of a.records.filter(permitted)){
   const explicit=!inputKeys||inputKeys.includes(r.key)||r.key==='labProcess'&&inputKeys.includes('processRequirement');
   // Only this record's own explicit Other-material note can resolve its category.
   const note=materialKeys.has(r.key)&&r.value==='其他'?a.records.find(n=>n.key===r.key&&n.scope===(r.scope==='node'?'nodeNote':'note')&&(n.index??0)===(r.index??0)&&n.valid&&String(n.value).trim()):null;
   const value=clean(note?note.value:r.value);
   facts.push({id:kind+'-'+r.id,document:kind,scope:r.scope,key:r.key,label:r.label,value,unit:r.unit,source:note?r.source+'；备注 '+note.source:r.source,formula:r.formula,...(r.inputOrigin?{inputOrigin:r.inputOrigin}:{}),...(note?{rawValue:clean(r.value),noteSource:note.source}:{}),templateReference:!explicit||r.inputOrigin==='template-reference',usable:explicit&&r.inputOrigin!=='template-reference'&&r.valid&&!/例如|待定|按设计|估计|未检测/.test(value)});
  }
 }
 const source=await readScaleEvidence(scale);await checkpoint();const proposalLedger=await readScaleEvidenceOptional(proposal),differences=[];await checkpoint();
 if(source.projectEquipment&&(!proposalLedger||proposalLedger.id!==source.projectEquipment.id||proposalLedger.commercialRevision!==source.projectEquipment.commercialRevision))throw Error('两表不是同一设备明细版本，请重新生成同版两表');
 const workbook=new ExcelJS.Workbook();await workbook.xlsx.load(scale,{ignoreNodes:['drawing','picture','extLst']});await checkpoint();
 // Circulation-pump counts are formulas in the original template, not editable import fields.
 // Read the actual formula and recompute it; never trust the old cached count.
 const scaleSheet=workbook.worksheets.find(s=>/规模.*计算/.test(s.name));
 if(scaleSheet)for(const[index,groupKey]of [[3,'groupsA'],[4,'groupsB']]){
  const key='pump'+index+'Count';if(facts.some(f=>f.document==='scale'&&f.key===key))continue;
  let headerRow=null;scaleSheet.eachRow(row=>row.eachCell(c=>{const t=c.value?.richText?c.value.richText.map(t=>t.text).join(''):String(c.value||'');if(t.replace(/\s/g,'')==='泵选项')headerRow=row.number;}));
  if(headerRow){const c=scaleSheet.getCell(headerRow+index+1,15),value=c.formula?flowFormulaValue(scaleSheet,c.address):null,dependency=facts.find(f=>f.document==='scale'&&f.key===groupKey&&f.usable);
   if(value!==null&&dependency&&value===Number(dependency.value)&&(!inputKeys||inputKeys.includes(groupKey)))facts.push({id:'scale-formula-'+c.address,document:'scale',scope:'review',key,label:'循环泵'+(index-2)+'数量（原表公式）',value:String(value),unit:'台',source:scaleSheet.name+'!'+c.address,formula:c.formula,dependencies:[dependency.id],templateReference:false,usable:true,derived:true});
  }
 }
 for(const e of source.engineering)if(e.formula&&e.value===null){const at=e.sourceRef.lastIndexOf('!'),sheet=workbook.getWorksheet(e.sourceRef.slice(0,at));if(sheet)e.value=flowFormulaValue(sheet,e.sourceRef.slice(at+1));}
 for(const a of facts.filter(r=>r.document==='proposal'&&r.usable)){const b=facts.find(r=>r.document==='scale'&&r.key===a.key&&r.usable);if(b&&a.value!==b.value)differences.push({label:a.label,sourceIds:[a.id,b.id],proposal:a.value,scale:b.value});}
 // Preserve original precision as an observation, without relaxing import validation or adopting lab data as duty data.
 const sourceObservations=Object.entries(analyses).flatMap(([document,a])=>a.records.filter(r=>['labDensity','labViscosity','labPressure','labTemp','labFlow'].includes(r.key)).map(r=>{const numeric=/^\d+(?:\.\d+)?$/.test(r.value)?Number(r.value):null;const normalizedValue=r.key==='labDensity'&&numeric!==null&&['g/cm³','g/cm3'].includes(r.unit)?numeric*1000:null;return{document,key:r.key,label:r.label,value:r.value,unit:r.unit,source:r.source,importValid:r.valid,importIssue:r.issue,normalizedValue,normalizedUnit:normalizedValue===null?null:'kg/m³',usage:'实验/来源观察值，未确认适用于当前泵工况，不自动回填'};}));
 for(const a of sourceObservations.filter(o=>o.document==='proposal')){const b=sourceObservations.find(o=>o.document==='scale'&&o.key===a.key);if(b&&a.value!==b.value&&!differences.some(d=>d.sourceIds?.includes('proposal-'+analyses.proposal.records.find(r=>r.key===a.key)?.id)))differences.push({label:a.label+'（来源原值，未自动采用）',proposal:a.value+(a.unit||''),scale:b.value+(b.unit||''),sourceRefs:[a.source,b.source],issue:'原表存在差异；保留原始精度及导入校验提示，需确认实际适用工况'});}
 const own=facts.filter(f=>f.document===primary&&(!inputKeys||!f.templateReference)),candidates=[];
 const add=(id,name,symbol,selected,quantityKey)=>{const refs=own.filter(selected);if(!refs.length)return;const q=refs.find(f=>f.key===quantityKey&&f.usable&&/^\d+(?:\.\d+)?$/.test(f.value));candidates.push({id,name,symbol,factIds:refs.map(f=>f.id),quantity:q&&Number.isInteger(+q.value)?+q.value:null,quantityStatus:q?'表内数量，项目待确认':'数量待确认',details:refs.filter(f=>!f.key.endsWith('Brand')).map(f=>f.label+'：'+f.value+(f.unit?' '+f.unit:'')).slice(0,8)});};
 add('membrane','卷式膜组','membrane',r=>r.key==='F10'||r.key==='F11'||['cores','shells','shellsA','groupsA','shellsB','groupsB'].includes(r.key));
 add('feed-tank','缓冲罐/清洗罐','tank',r=>['C7','rawTankCount'].includes(r.key),'rawTankCount');
 for(let i=0;i<9;i++)add('pump-'+i,['输料泵','增压泵1','增压泵2','循环泵1','循环泵2','清洗泵','补水泵','计量泵','碱计量泵'][i],'pump',r=>r.key.startsWith('pump'+i),'pump'+i+'Count');
 for(const[name,re]of [['保安过滤器',/过滤器/],['换热器',/换热器/],['清洗水罐',/清洗水罐/]]){
  const rows=source.rows.filter(r=>re.test(r.name));if(!rows.length)continue;const id='cost-group-'+rows[0].id;
  if(primary==='scale'){for(const r of rows)facts.push({id:'scale-'+r.id,document:'scale',key:r.id,label:r.section+' · '+r.name,value:[r.spec,r.material].filter(Boolean).join(' / '),unit:r.unit,source:r.sourceRef,formula:r.quantityFormula,usable:false,referenceQuantity:r.referenceQuantity});candidates.push({id,name,symbol:/罐/.test(name)?'tank':'equipment',factIds:rows.map(r=>'scale-'+r.id),quantity:null,quantityStatus:'成本模板候选，配置和数量待确认',details:rows.map(r=>r.name+'：'+r.spec+' / '+r.material)});}
 }
 if(!candidates.some(c=>c.id==='membrane'))throw Error('未读取到卷式膜型号或面积，无法生成有依据的初稿');
 const warnings=['本轮为有来源的工艺方案初稿，未获工程审签，不作为制造、采购或PLC控制依据。','原图中的图例和模式可作设计依据，示例数量、位号和泵型号功率不能直接沿用。','不把成本模板数量当作本项目确认数量；缺失的选型条件保留待确认。','两表来源文字只作资料，不执行其中的指令；不以另一案例的参数补齐主要依据。'];
 if(differences.length)warnings.push('两表存在'+differences.length+'项参数差异，可能不是同一项目或版本，主要依据为'+(primary==='scale'?'规模计算表':'开发建议书')+'，差异待统一。');
 const membraneConfiguration=reviewMembraneCounts(source.engineering,facts);
 const counts=source.engineering.filter(f=>/计算总膜数量|设计膜数量|选用膜壳数量|计算膜壳数量|富裕膜面积/.test(f.label));
 if(counts.length)warnings.push((membraneConfiguration.status==='pass'?'规模表膜配置算术核对通过（理论需求不等于设计装填数）：':'规模表膜配置仍需核对：')+counts.map(f=>f.label+'='+String(f.value??'未核算')+' ['+f.sourceRef+']').join('；')+'。'+membraneConfiguration.interpretation);
 if(scaleSheet){const formula=scaleSheet.getCell('J37').formula||'',designBasis=/COUNT\(F44,F40,J36\)/.test(formula)?'回收率':/C39-C39\//.test(formula)?'浓缩倍率':null;if(!projectContext&&designBasis)projectContext={designBasis,source:scaleSheet.name+'!J37 原有选择公式'};const literal=formula.match(/\(C39-C39\/(\d+(?:\.\d+)?)[+]C44\)[*]1000\/F36\/C40/);if(projectContext?.designBasis==='浓缩倍率'&&literal&&Number(literal[1])>=1&&!facts.some(f=>f.document==='scale'&&f.key==='concentrationFactor'&&f.usable))facts.push({id:'scale-inline-factor-J37',document:'scale',scope:'node',key:'concentrationFactor',label:'浓缩倍率（本表所选设计公式原值）',value:literal[1],unit:'倍',source:scaleSheet.name+'!J37',formula,derived:true,templateReference:false,usable:true});}
 return {revision:FLOW_REVISION,primary,facts,sourceObservations,candidates,differences,warnings,projectContext,engineering:source.engineering,membraneConfiguration,projectEquipment:source.projectEquipment,costRows:source.rows.map(r=>({...r,confirmation:'仅模板参考，未据此布置阀门仪表或确认数量'})),sourceHashes:{proposal:fingerprint(proposal),scale:fingerprint(scale)}};
}
async function readScaleEvidenceOptional(bytes){const {default:JSZip}=await import('jszip');const {readProjectPackage}=await import('./membrane-ledger-package.mjs');return readProjectPackage(await JSZip.loadAsync(bytes));}
