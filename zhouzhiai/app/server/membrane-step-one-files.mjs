import {standardProposals} from '../shared/membrane-standard-design.mjs';
import {readResearchForm,matchedSchedule} from './membrane-design-intake.mjs';
import {caseLinkKeys,deriveCaseWorkflow,resolveCasePipes} from '../shared/membrane-case-workflow.mjs';
import {inactiveLoopSelection,reviewLabel,reviewUnit,coilReviewKeys,equipmentSpec,reviewField,reviewInputSpec} from './membrane-review-inputs.mjs';
export {reviewLabel,coilReviewKeys,equipmentSpec,reviewField} from './membrane-review-inputs.mjs';
import {allGuidelineFields,guidelineFields} from '../shared/membrane-guideline-selection.mjs';
import {selectionFields,selectionFieldKeys,selectionModelKeys} from '../shared/membrane-selection-engine.mjs';
import JSZip from 'jszip';
import {cipSourceFields} from '../shared/membrane-flow-engineering.mjs';
import {pumpConnectionKeys,pumpConnectionOptions} from '../shared/membrane-pump-connection.mjs';
import {normalizePiping} from '../shared/membrane-piping.mjs';
import {readProjectPackage} from './membrane-ledger-package.mjs';
import {otherEquipmentCatalog,otherEquipmentFields,otherEquipmentSpec} from '../shared/membrane-bom.mjs';
import ExcelJS from 'exceljs';
import {equipmentExtraFields,pipeKinds} from '../shared/membrane-equipment.mjs';
import {randomUUID} from 'node:crypto';
import {officePackageBytes} from './office-package.mjs';
import {catalog} from '../shared/membrane-step-one-catalog.mjs';
import {normalizeStepOne,moduleFields,moduleTypes,pressureResults,coilReviewResults,stepOneIssues,moduleScopedKeys,moduleConditions,moduleMaterialFields} from '../shared/membrane-step-one.mjs';
import {calculatePublicModule} from '../shared/membrane-step-one-public-math.mjs';
import {addCalculationRows} from './membrane-step-one-file-math.mjs';
import {coilModelSelection,coilLoopFormula} from '../shared/membrane-coil-selection.mjs';

export const documentKinds={proposal:'开发建议书',scale:'规模计算书'};
const globalFields=catalog.schema.fields.filter(f=>!f.auto&&!['process','factor-results','recovery-results'].includes(f.group));
const options=catalog.schema.options.map(([cell,label])=>({cell,label,options:['不需要','需要','其他'],group:'extra'}));
const globals=[...globalFields,...options];
const groups={basic:'项目基本信息',extra:'选配装置',operation:'运行与储罐',introduction:'工艺介绍',feed:'进料水技术指标',experiment:'实验工程数据',evaluation:'实验评价与清洗恢复',control:'控制与电气',clean:'清洗条件',material:'材质与公用工程',urs:'特殊要求',scope:'供货安装范围',document:'项目文件需求'};
const norm=s=>String(s??'').normalize('NFKC').replace(/[\s\u00a0_：:／/（）()·、*%％²³℃]/g,'').toLowerCase();
// Original templates flatten checkbox values and notes into one cell. Match
// complete option tokens only: a mention such as “不需要工艺原理图” is a note.
function originalChecklist(raw,field){
 const text=String(raw??''),allowed=[...field.checklist.map(([value])=>value),'其他'];
 try{const value=JSON.parse(text);if(Array.isArray(value?.selected)&&value.selected.every(v=>allowed.includes(v))&&typeof value.notes==='string')return {value:JSON.stringify({selected:value.selected,notes:value.notes}),other:''};}catch{}
 const selected=[],notes=[],other=[];let mode='selection';
 for(const piece of text.split(/[；\r\n]+/)){const token=piece.trim();if(!token)continue;
  if(selected.includes('其他')&&/^其他说明[：:]/.test(token)){mode='other';other.push(token.replace(/^其他说明[：:]/,''));continue;}
  if(/^补充说明[：:]/.test(token)){mode='notes';notes.push(token.replace(/^补充说明[：:]/,''));continue;}
  if(mode==='other'){other.push(token);continue;}if(mode==='notes'){notes.push(token);continue;}
  let matches=allowed.filter(v=>norm(v)===norm(token));
  if(!matches.length&&field.cell==='B59'&&/^[ABC]$/.test(token))matches=allowed.filter(v=>v.startsWith(token+' '));
  if(matches.length===1){if(!selected.includes(matches[0]))selected.push(matches[0]);}else{mode='notes';notes.push(token);}
 }
 return {value:JSON.stringify({selected,notes:notes.join('；')}),other:other.join('；')};
}
const active=d=>d.processRoutes.nodes.slice(0,Number(d.values.F5)||0);
const uid=()=>'route-'+randomUUID();
const selectionSpec=key=>{const f=selectionFields.find(f=>f.key===key);return f?{...f,type:f.type||'text'}:null;};
const nonempty=v=>v!==null&&v!==undefined&&String(v).trim()!=='';
const ref=(sheet,address)=>`'${sheet.replaceAll("'","''")}'!${address}`;
function scalar(cell,seen=new Set(),depth=0){
 if(!cell||depth>20||seen.has(cell.address))return null;
 let v=cell.value;if(v===null||v===undefined)return null;
 if(v instanceof Date)return v.toISOString().slice(0,10);
 if(typeof v==='object'&&v.richText)return v.richText.map(x=>x.text).join('');
 if(typeof v==='object'&&v.formula){
  // Recompute only local arithmetic from its inputs; never execute formulas or trust stale caches.
  const f=v.formula.replace(/^=/,'').trim(),tokens=f.match(/\$?[A-Z]{1,3}\$?[1-9]\d*|\d+(?:\.\d+)?|[+*/()\-]/g);
  if(!tokens||tokens.join('')!==f.replace(/\s/g,''))return null;let at=0;const next=new Set(seen).add(cell.address);
  const atom=()=>{let t=tokens[at++];if(t==='-')return -atom();if(t==='+')return atom();if(t==='('){const n=sum();if(tokens[at++]!==')')throw Error();return n;}if(/^\$?[A-Z]/.test(t||'')){const n=scalar(cell.worksheet.getCell(t.replaceAll('$','')),next,depth+1);if(typeof n!=='number')throw Error();return n;}if(!/^\d/.test(t||''))throw Error();return Number(t);};
  const product=()=>{let n=atom();while(['*','/'].includes(tokens[at])){const op=tokens[at++],b=atom();if(op==='/'&&b===0)throw Error();n=op==='*'?n*b:n/b;}return n;};
  const sum=()=>{let n=product();while(['+','-'].includes(tokens[at])){const op=tokens[at++],b=product();n=op==='+'?n+b:n-b;}return n;};
  try{const n=sum();return at===tokens.length&&Number.isFinite(n)?n:null;}catch{return null;}
 }
 if(typeof v==='object')return null;return v;
}
function valueText(cell,f){let v=scalar(cell);if(v===null)return '';if(f?.type==='number'&&typeof v==='number'&&f.cell==='C12'&&cell.numFmt?.includes('%'))v*=100;if(f?.checklist&&typeof v==='string'&&!v.startsWith('{')){const [selected,note='']=v.split('\n补充说明：');v=JSON.stringify({selected:selected.split('；').filter(Boolean),notes:note});}if(f?.options){const match=f.options.filter(x=>norm(x)===norm(v));if(match.length===1)v=match[0];}return f?.cell==='F10'?String(v):String(v).trim();}
function validValue(value,f){
 if(!value.trim())return '空白未导入';if(value.length>(f?.maxLength||12000))return '内容超过允许长度';
 if(f?.options&&!f.options.includes(value))return '无法唯一对应现有勾选项，请人工核对';
 if(f?.checklist){try{const x=JSON.parse(value);if(!Array.isArray(x.selected)||x.selected.some(v=>![...f.checklist.map(x=>x[0]),'其他'].includes(v))||typeof x.notes!=='string')throw Error();}catch{return '文件需求或供货范围格式不匹配';}}
 if(f?.type==='date'&&!/^\d{4}-\d{2}-\d{2}$/.test(value))return '日期格式无法识别';
 if(f?.type==='number'){if(!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(value)||!Number.isFinite(Number(value)))return '包含范围、文字或无效数值，请核对后手填';const n=Number(value);if(f.min!==undefined&&n<f.min||f.max!==undefined&&n>f.max)return '数值超出允许范围';if(f.integer&&!Number.isInteger(n))return '本项要求整数';if(!f.preservePrecision&&Math.abs(n*10-Math.round(n*10))>1e-7)return '超过一位小数，请核对填写精度';}
 return '';
}
function spec(scope,key,type){if(scope==='global')return globals.find(f=>f.cell===key);if(scope==='node')return moduleFields(type).find(f=>f.cell===key);return null;}
// Original material cells intentionally retain template defaults when no choice
// was made. An unchanged package can distinguish those defaults from the actual
// module inputs. Empty choices stay empty; an import never clears another module.
function restoreModuleMaterialInputs(records,ledger){
 const saved=ledger.savedProjectInputs?.moduleMaterials;
 if(saved?.version!==1)return;
 for(const field of moduleMaterialFields)for(const [part,scopes,scope,specification] of [
  ['values',['global','node'],'node',field],
  ['notes',['note','nodeNote'],'nodeNote',{label:field.label+'备注'}]
 ]){
  const raw=saved[part]?.[field.cell];if(typeof raw!=='string')continue;
  const existing=records.find(r=>r.key===field.cell&&r.index<=0&&scopes.includes(r.scope));
  if(!raw.trim()){
   if(existing)Object.assign(existing,{value:'',valid:false,issue:'原项目未选择；原表保留值仅作模板参考',formula:null,inputOrigin:'template-reference'});
   continue;
  }
  const issue=validValue(raw,specification),data={value:raw,valid:!issue,issue,formula:null,inputOrigin:'saved-input',source:existing?.source||'本模块保存的填写值（原表未修改，非厂家确认）'};
  if(existing)Object.assign(existing,data);
  else records.push({id:'item-'+records.length,scope,key:field.cell,index:0,label:specification.label,...data});
 }
}
// N59:N62 retain the original auxiliary pump materials even without a selection.
// Only an intact project package distinguishes these from explicit worksheet input.
function flagRetainedPumpMaterials(records,ledger){
 const saved=ledger.savedReviewInputs;
 if(saved?.version!==1||!saved.values)return;
 for(const [i,material] of [[5,'304'],[6,'304'],[7,'PVC'],[8,'PVC']]){
  const key='pump'+i+'Material';
  if(String(saved.values[key]??'').trim())continue;
  const record=records.find(r=>r.scope==='review'&&r.index===0&&r.key===key&&r.source==='规模计算表!N'+(54+i));
  if(record&&!record.formula&&record.value===material)
   Object.assign(record,{value:'',valid:false,issue:'该泵未选材质，原表保留模板值',inputOrigin:'template-reference'});
 }
}
export const STEP_ONE_ANALYSIS_REVISION=21;
export async function analyzeStepOneFile(bytes,kind,{includeEmpty=false}={}){
 if(!documentKinds[kind])throw Error('请选择开发建议书或规模计算书');await officePackageBytes(bytes);
 const wb=new ExcelJS.Workbook();await wb.xlsx.load(bytes,{ignoreNodes:['drawing','picture','extLst']});if(wb.worksheets.length>120)throw Error('工作表过多');let count=0;for(const s of wb.worksheets){if(s.rowCount>20000)throw Error('工作表行数过多');s.eachRow(r=>r.eachCell(()=>{if(++count>150000)throw Error('工作簿内容过多');}));}
 const records=[],warnings=[],routeTypes=[],savedCaseLinks=[],savedPipingOrigins=[];let native=false;
 function add(scope,key,type,index,cell,f,override){const value=override??valueText(cell,f);if(!nonempty(value)&&!includeEmpty){if(cell.formula)warnings.push(cell.worksheet.name+'!'+cell.address+' 公式无法可靠重算，未作为填写值导入。');return;}const issue=validValue(String(value??''),f),master=cell.isMerged?cell.master:cell;records.push({id:'item-'+records.length,scope,key,type,index,label:f?.label||key,unit:f?.unit||'',value:String(value??''),valid:!issue,issue,source:cell.worksheet.name+'!'+master.address,formula:cell.formula||null,...(includeEmpty?{inputType:f?.type||'text',preserveDefault:f?.preserveDefault||f?.group==='material'||otherEquipmentSpec(key)?.suffix==='Material'||otherEquipmentSpec(key)?.suffix==='Brand'||/pump\d(?:Material|Brand)$/.test(key),percent:f?.percent||cell.numFmt?.includes('%')||false,...(key==='rawTankCount'&&typeof scalar(cell)==='string'?{embeddedText:String(scalar(cell))}:{})}:{} )});}
 const research=wb.worksheets.filter(s=>String(scalar(s.getCell('C2'))||'').replace(/\s/g,'')==='标准装备研发需求表');
 if(research.length){
  if(research.length!==1)throw Error('含多份研发需求表，请分模块导入');
  const sheet=research[0];
  readResearchForm(sheet,{warnings,put(scope,key,a,value,source){
   const f=scope==='review'?reviewInputSpec(key):spec(scope,key,'卷式纳滤');
   add(scope,key,'',0,sheet.getCell(a),f,value);
   if(source)records.at(-1).source=sheet.name+'!'+source;
  }});
  const values=Object.fromEntries(records.filter(x=>x.valid).map(x=>[x.key,x.value]));
  const schedule=matchedSchedule(values,values);
  if(schedule){
   const extra=(scope,key,value,source)=>{
    add(scope,key,'',0,sheet.getCell('B4'),scope==='review'?reviewInputSpec(key):spec(scope,key,'卷式纳滤'),String(value));
    records.at(-1).scheduleBasis=schedule.match.name;
    records.at(-1).source=schedule.match.name+' · '+source;
   };
   const note=values.processRequirement.normalize('NFKC');
   for(const [k,v] of Object.entries({State:'配置',Count:schedule.bags,Source:schedule.match.name+' 同标准号工艺材料清单，进料袋式过滤器，清洗峰值另核'}))
    extra('review','bom11'+k,v,'进料袋式过滤器');
   for(const [k,v] of Object.entries({State:'配置',Count:1,Source:schedule.match.name+' 同标准号工艺材料清单，透析总管止回阀，接口按本项目核对'}))
    extra('review','bom47'+k,v,'透析总管止回阀');
   if(values.C25==='需要'&&+values.C7===schedule.tank&&/配换热盘管/.test(note)){
    extra('global','rawTankCount',1,'清单 CIP 罐');
    extra('review','bom52Material','304','清单 CIP 罐材质');
   }
   if(note.includes('配置'+schedule.area+'m2的列管式换热器')&&!/不配置列管式换热器/.test(note)){
    for(const [k,v] of Object.entries({State:'配置',Count:1,Material:'316L',Model:schedule.conflict?'面积待确认':schedule.area+' m²',Source:schedule.match.name+' 同标准号工艺材料清单，内循环管路。'+schedule.conflict}))
     extra('review','bom35'+k,v,'清单列管式换热器及备注');
    if(schedule.conflict)warnings.push('内循环换热器面积待确认，'+schedule.conflict+'。');
   }
   warnings.push('完整采用匹配的研发设计参数将联动标准泵工况，手填项保留。'+(schedule.match.warning||''));
  }
  return {analysisRevision:STEP_ONE_ANALYSIS_REVISION,research:true,native,routeTypes,records,warnings,savedCaseLinks,savedPipingOrigins};
 }
 const data=wb.getWorksheet('填写数据');
 if(data&&data.getCell('A1').value==='舟知步骤一文件'){
  native=true;if(data.getCell('B1').value!==1)throw Error('该文件版本暂不支持');
  for(let r=4;r<=data.rowCount;r++){
   const row=data.getRow(r),path=String(row.getCell(8).value||''),type=String(row.getCell(3).value||''),index=Number(row.getCell(2).value)-1,cell=row.getCell(6),m=path.match(/^(global|node|note|nodeNote|review|equipment|point):([a-zA-Z0-9_-]+)$/);
   if(!m)continue;const [,scope,key]=m;
   if(['node','nodeNote','review','equipment'].includes(scope)&&!moduleTypes.includes(type)){if(type===''){warnings.push('存在未选择工艺的空白节点，本次未导入这些节点参数。');continue;}throw Error('文件中的工艺类型无效');}
   if(['node','nodeNote','review','equipment'].includes(scope)){if(!Number.isSafeInteger(index)||index<0||index>=100)throw Error('文件流程序号无效');if(routeTypes[index]&&routeTypes[index]!==type)throw Error('同一流程出现不同工艺类型');routeTypes[index]=type;}
   const f=scope==='equipment'?equipmentSpec(key):scope==='review'?reviewInputSpec(key)||allGuidelineFields.find(f=>f.key===key)||selectionSpec(key)||otherEquipmentSpec(key)||{label:reviewLabel(key),type:/(?:Model|Material|Brand|Name|Source|Connection|ConnectionNote)$|^(arrangementNote|designBasis)$/.test(key)?'text':'number',min:0,preservePrecision:true,...(key==='designBasis'?{options:['浓缩倍率','回收率']}:{})}:spec(scope,key,type);if(scope==='global'&&!f||scope==='node'&&!f)continue;
   if(scope==='review'&&!(guidelineFields(type).some(f=>f.key===key)||reviewField(key)&&['卷式纳滤','卷式反渗透'].includes(type)))continue;
   if(scope==='equipment'&&(type!=='中空超滤'||!f))continue;
   if(scope==='note'&&!globals.some(f=>f.cell===key||f.cell+'Other'===key))continue;
   if(scope==='nodeNote'&&!moduleFields(type).some(f=>f.cell===key))continue;
   if(scope==='point'&&!/^\d{1,2}-[0-2]$/.test(key))continue;
   add(scope,key,type,index,cell,f||{label:String(row.getCell(4).value||key),...(scope==='point'?{type:'number',min:0}:{} )});
  }
  if(routeTypes.some(x=>!moduleTypes.includes(x))||routeTypes.length&&routeTypes.filter(Boolean).length!==routeTypes.length)throw Error('工艺流程序号不连续');
 }else{
  const sheet=wb.worksheets.find(s=>String(scalar(s.getCell('A3'))||'').includes('业主')&&[scalar(s.getCell('B2')),scalar(s.getCell('C2'))].map(x=>String(x||'')).some(s=>/建议书|计算书/.test(s)));
  if(!sheet)throw Error('未识别到开发建议书或规模计算书表头，请使用原有表单或下载的舟知文件');
  warnings.push('原表套数为装置套数，本次映射到目标工艺节点的台数；不会据此复制多条工艺路线。');
  const cells=[];sheet.eachRow(r=>r.eachCell(c=>{if(typeof scalar(c)==='string')cells.push(c);}));
  const designRow=cells.find(c=>norm(scalar(c))==='工艺设计参数')?.row;if(!designRow)throw Error('缺少工艺设计参数分区，无法可靠识别');
  const find=(aliases,section)=>cells.find(c=>aliases.some(x=>norm(scalar(c))===norm(x))&&(section==='design'?c.row>=designRow&&c.row<designRow+11:section==='lab'?c.row<designRow:true));
  const mapping=[['global','B2',['业主名称']],['global','B3',['业主电话']],['global','B4',['项目名称']],['global','F2',['编制人']],['global','F3',['编制日期']],['global','F4',['需求日期']],['global','B5',['装置名称']],['global','B6',['可共用部分']],['global','C7',['原水箱','进料罐体积/数量','缓冲罐/清洗罐容积','CIP清洗罐容积/数量','缓冲罐/清洗罐容积/数量'],'design'],['global','C8',['运行模式'],'design'],['global','C9',['清洗模式'],'design'],
   ['node','C10',['单套进料总量'],'design'],['node','C11',['设计工作时间'],'design'],['node','C15',['加水体积'],'design'],['node','concentrationFactor',['浓缩倍数','浓缩倍率'],'design'],['node','C12',['回收率（%）','回收率'],'design'],['node','F7',['设计膜通量'],'design'],['node','F10',['膜元件型号','膜元件型号（参考）'],'design'],['node','F11',['膜元件面积'],'design'],['node','F12',['来料温度'],'design'],['node','F13',['设计控温范围'],'design'],['node','F14',['设计最高压力'],'design'],['node','B17',['管道表面焊接等级']],['node','deviceCount',['套数']]];
  if(includeEmpty){const ratio=find(['加水倍数'],'design');if(ratio)add('calculated',kind==='proposal'?'factorWaterRatio':'C14','',0,sheet.getCell(ratio.row,ratio.col+1),{label:'加水倍数',type:'number',preservePrecision:true});}
  const labs={labPrevious:['前工艺介绍'],labProcess:['本装置工艺介绍'],labMaterial:['物料名称'],labMw:['产品分子量'],labConcentration:['产品浓度'],labWet:['湿固浓度'],labDensity:['密度'],labViscosity:['粘度'],labSolvent:['溶剂种类及浓度'],labFeedTemp:['来料温度'],labPh:['pH范围'],labConductivity:['电导率'],labChloride:['氯离子浓度'],labTransmittance:['透光度'],labModel:['膜元件型号'],labChannel:['膜元件流道'],labArea:['膜元件面积'],labCount:['膜元件数量'],labHours:['工作时间'],labFeed:['进料体积'],labConcentrate:['浓缩液体积'],labWater:['加水体积'],labFiltrate:['滤液体积'],labFlux:['批次平均通量'],labFilter:['保安过滤方式'],labTemp:['实验温度'],labPressure:['进压/跨膜压差'],labDrop:['单膜压降'],labFlow:['单膜循环流量'],labBatches:['稳定批次数'],labQuality:['实验滤液或浓液质量评价指标'],labRecovery:['实验清洗恢复情况']};
  for(const [key,aliases]of Object.entries(labs))mapping.push(['global',key,aliases,'lab']);
  for(const f of globals.filter(f=>['control','clean','material','urs'].includes(f.group)))mapping.push(['global',f.cell,[f.label,f.label.replace('／','/')]]);
  for(const f of options)mapping.push(['global',f.cell,[f.label,f.label.replaceAll(' ','')]]);
  const used=new Set();
  for(const[scope,key,aliases,section]of mapping){const label=find(aliases,section);if(!label)continue;const cell=sheet.getCell(label.row,label.col+1);const token=scope+':'+key;if(used.has(token))continue;used.add(token);const f=spec(scope,key,'卷式纳滤');add(scope,key,'',0,cell,f);
   if(f?.options){const note=sheet.getCell(label.row,label.col+2),example=/备注药剂|选填|例如|根据设计|m3|m³|批次式|停机\s*CIP|LMH|℃/i.test(String(scalar(note)));if(includeEmpty&&moduleScopedKeys.has(key)&&!note.formula)add(scope==='node'?'nodeNote':'note',key,'',0,note,{label:f.label+'备注',preserveDefault:true},example?'':undefined);else if(nonempty(scalar(note))&&!example)add(scope==='node'?'nodeNote':'note',key,'',0,note,{label:f.label+'备注'});}
  }
  if(!includeEmpty&&kind==='proposal'){
   const special=cells.find(c=>/^对设备结构.*特殊要求/.test(norm(scalar(c))));
   if(special&&!records.some(r=>r.key==='B31'))add('global','B31','',0,sheet.getCell(special.row+1,special.col),spec('global','B31'));
   const factor=records.find(r=>r.key==='concentrationFactor'&&r.valid&&+r.value>1);
   if(factor&&!records.some(r=>r.key==='C12'&&r.valid)&&!wb.getWorksheet('设备明细'))
    add('review','designBasis','',0,sheet.getCell(factor.source.split('!').at(-1)),reviewInputSpec('designBasis'),'浓缩倍率');
  }
  const addChecklist=(key,cell)=>{const f=spec('global',key),text=String(scalar(cell)||''),parsed=originalChecklist(text,f);if(includeEmpty||text)add('global',key,'',0,cell,f,parsed.value);if(parsed.other)add('note',key+'Other','',0,cell,{label:f.label+'其他说明'},parsed.other);};
  const scopeLabel=find(['工程供货安装服务工程外围范围']);if(scopeLabel)addChecklist('B55',sheet.getCell(scopeLabel.row+7,scopeLabel.col+1));
  const docLabel=find(['项目文件需求']);if(docLabel)addChecklist('B59',sheet.getCell(docLabel.row,docLabel.col+1));
  for(const [key,labels]of [['cores',['选用膜壳装芯数']],['shells',['选用膜壳数量（支）','选用膜壳数量']],['loopGroups',['设计内循环组数']]]){const label=find(labels);if(label&&label.col>=9)add('review',key,'',0,sheet.getCell(label.row,label.col+1),{label:reviewLabel(key),type:'number',min:0,preservePrecision:true});}
  {
   const arrangement=find(['设计内循环排列形式']);if(arrangement&&arrangement.col>=9)for(const [i,key] of ['shellsA','groupsA','shellsB','groupsB'].entries())add('review',key,'',0,sheet.getCell(arrangement.row,arrangement.col+i+1),{label:reviewLabel(key),type:'number',min:0,preservePrecision:true});
   for(const [key,labels,offset] of [['loopFlowA',['设计单支膜壳循环流量(m3/h)'],1],['twofoldFlux',['设计进料流量（按浓缩2倍点通量）'],2]]){const label=find(labels);if(label&&label.col>=9)add('review',key,'',0,sheet.getCell(label.row,label.col+offset),{label:reviewLabel(key),type:'number',min:0,preservePrecision:true});}
   const sim=cells.find(c=>norm(scalar(c))==='运行组'&&c.col>=9);if(sim){const master=sim.isMerged?sim.master:sim,merge=(sheet.model.merges||[]).find(range=>range.split(':')[0]===master.address),start=merge?Number(merge.split(':').at(-1).match(/\d+$/)[0])+1:sim.row+1;for(let i=0;i<3;i++)for(const [offset,key] of [[1,'simFeed'],[2,'simArea'],[3,'simFlux'],[6,'simRatio'],[7,'simInstant'],[9,'simDiscounted'],[10,'simWater']]){if(!reviewField(key+i))continue;add('review',key+i,'',0,sheet.getCell(start+i,sim.col+offset),{label:reviewLabel(key+i),type:'number',min:0,preservePrecision:true});}}
   for(const[key,labels]of [['fluxDiscount',['折扣通量','通量折扣']],['waterDiscount',['补水通量折扣']]]){const label=find(labels);if(label&&label.col>=9){const c=sheet.getCell(label.row+1,label.col),value=scalar(c);add('review',key,'',0,c,{label:reviewLabel(key),type:'number',min:0,max:100,preservePrecision:true,percent:true},typeof value==='number'?String(value*100):undefined);}}
  }
  const pumpHeader=find(['泵选项']);if(!wb.getWorksheet('设备明细')&&pumpHeader&&pumpHeader.col>=9)for(let i=0;i<9;i++)for(const[offset,suffix]of ['Model','Flow','Head','Power','Material','Count','Brand'].entries()){const key='pump'+i+suffix;if(!reviewField(key))continue;add('review',key,'',0,sheet.getCell(pumpHeader.row+i+1,pumpHeader.col+offset+1),{label:reviewLabel(key),unit:reviewUnit(key),type:['Model','Material','Brand'].includes(suffix)?'text':'number',min:0,preservePrecision:true});}
  // The original cleaning-flow row is an input only when a person supplied a
  // literal. The template's J50=J39 refers to element count, not a flow; do not
  // convert that formula or its stale cache into a confirmed cleaning duty.
  const cleaningFlow=find(['设计进料流量（按清洗流量）']);
  if(cleaningFlow&&cleaningFlow.col>=9){const cell=sheet.getCell(cleaningFlow.row,cleaningFlow.col+1);if(cell.formula)warnings.push(sheet.name+'!'+cell.address+' 清洗流量仍为公式，不能确认它是独立清洗运行点，未作为清洗流量导入。');else add('review','cipFlow','',0,cell,{label:reviewLabel('cipFlow'),unit:'m³/h',type:'number',min:0.1});}
  // Only a literal at the uniquely identified cleaning-permeate flow input is
  // a declared value. Never promote the template's 15*area formula or its cache.
  const cleaningHeader=cells.find(c=>(!c.isMerged||c.master.address===c.address)&&norm(scalar(c))==='清洗走水'&&c.col>=9);
  if(cleaningHeader){const row=cleaningHeader.row,col=cleaningHeader.col,labels=['进水','透析','浓缩'];
   if(labels.every((label,i)=>norm(scalar(sheet.getCell(row+1,col+i)))===norm(label))&&['流量m3h','设计值'].includes(norm(scalar(sheet.getCell(row+3,9))))){
    const cell=sheet.getCell(row+3,col+1);if(cell.formula){if(!includeEmpty)warnings.push(sheet.name+'!'+cell.address+' 清洗透析流量为计算值，不作为独立填写的清洗运行点导入。');}
    else add('review','cipPermeateFlow','',0,cell,reviewInputSpec('cipPermeateFlow'));
   }
  }
  if(!includeEmpty&&kind==='proposal'){
   const notes=[],feed=find(['进料罐体积/数量'],'design');
   if(feed){
    const volume=scalar(sheet.getCell(feed.row,feed.col+1)),unit=scalar(sheet.getCell(feed.row,feed.col+2));
    if(volume!=null)notes.push('提资进料罐 '+volume+' '+(unit||''));
    const i=records.findIndex(r=>r.key==='C7');if(i>=0)records.splice(i,1);
    warnings.push('进料罐单独列示，不计入清洗罐。');
   }
   for(const row of records){
    if(row.key==='F12'&&!row.valid)notes.push('提资来料温度 '+row.value+' ℃');
    if(['C28','F27','F28'].includes(row.key)&&!row.valid){
     const m=row.value.match(/^([+-]?\d+(?:\.\d+)?)\s*(?:℃|°C)(?:[，,]\s*\d+(?:\.\d+)?\s*bar)?$/i);
     if(m&&!validValue(m[1],spec('global',row.key))){notes.push(row.label+' '+row.value);Object.assign(row,{value:m[1],valid:true,issue:''})}
    }
   }
   const specialText=records.find(r=>r.key==='B31')?.value||'';
   const makeup=specialText.split(/[。\n]/).find(t=>/^输料泵后补水(?:[，,；;\s]|$)/.test(t.trim()));
   if(makeup)notes.push(makeup.trim());
   const intro=records.find(r=>r.key==='labProcess');
   if(intro&&notes.length)intro.value=[intro.value,...notes].join('\n');
   else if(notes.length)add('node','processRequirement','',0,feed||sheet.getCell('A36'),spec('node','processRequirement','卷式纳滤'),notes.join('\n'));
   records.forEach((r,i)=>r.id='item-'+i);
  }
  // Count embedded in the original tank unit cell is distinct from its volume.
  const tank=find(['原水箱','进料罐体积/数量','缓冲罐/清洗罐容积','CIP清洗罐容积/数量','缓冲罐/清洗罐容积/数量'],'design');if(tank&&(includeEmpty||kind!=='proposal'||norm(scalar(tank))!==norm('进料罐体积/数量'))){const unit=sheet.getCell(tank.row,tank.col+2),m=String(scalar(unit)||'').match(/[（(]\s*(\d*(?:\.\d+)?)\s*[）)]\s*个/);if(m&&(m[1]||includeEmpty))add('global','rawTankCount','',0,unit,spec('global','rawTankCount'),m[1]);}
  const pointHeader=cells.find(c=>norm(scalar(c))==='浓缩倍数'&&c.row<designRow&&c.col>=5);if(pointHeader&&pointHeader.col>=5)for(let i=0;i<6;i++){const row=pointHeader.row+1+i,p=sheet.getCell(row,pointHeader.col);if(!includeEmpty&&typeof scalar(p)!=='number')continue;for(let j=0;j<3;j++)add('point',i+'-'+j,'',0,sheet.getCell(row,pointHeader.col+j),{label:`实验点位${i+1} ${['浓缩倍数','通量','压力'][j]}`,type:'number',min:0});}
  const equipmentSheet=wb.getWorksheet('设备明细');if(equipmentSheet&&scalar(equipmentSheet.getCell('A1'))==='舟知泵设备明细'){
   const addReview=(key,cell,type='number')=>{if(!reviewField(key)||cell.formula)return;add('review',key,'',0,cell,{label:reviewLabel(key),type,min:0,preservePrecision:true});};
   for(let i=0;i<9;i++)for(const [col,suffix]of [['C','Model'],['D','Flow'],['E','Head'],['F','Power'],['G','Material'],['H','Count'],['I','Standby'],['K','Load'],['L','Hours'],['M','Brand'],['N','UnitPrice'],['O','PriceSource'],['P','Source']])addReview('pump'+i+suffix,equipmentSheet.getCell(col+(i+5)),['Model','Material','Brand','PriceSource','Source'].includes(suffix)?'text':'number');
   addReview('pump7Name',equipmentSheet.getCell('B12'),'text');if(!equipmentSheet.getCell('H8').formula)addReview('groupsA',equipmentSheet.getCell('H8'));if(!equipmentSheet.getCell('H9').formula)addReview('groupsB',equipmentSheet.getCell('H9'));addReview('annualDays',equipmentSheet.getCell('B19'));addReview('electricityPrice',equipmentSheet.getCell('B20'));addReview('dailyFeedVolume',equipmentSheet.getCell('B22'));addReview('dailyProductVolume',equipmentSheet.getCell('D22'));for(const [i,p]of pipeKinds.entries())for(const[col,k]of [['C','Parallel'],['E','DN'],['F','PN']])addReview('pipe'+p.key+k,equipmentSheet.getCell(col+(25+i)));
  }
  const otherSheet=wb.getWorksheet('其他设备明细');
  if(otherSheet&&scalar(otherSheet.getCell('A1'))==='舟知其他设备明细v1'){
   for(const [i,ref]of otherEquipmentCatalog.entries()){
    const r=i+5;if(scalar(otherSheet.getCell('A'+r))!==ref.key||scalar(otherSheet.getCell('B'+r))!==ref.group||scalar(otherSheet.getCell('C'+r))!==ref.name)throw Error('其他设备明细标识或顺序不匹配，请核对文件');
    for(const[col,suffix]of [['D','Model'],['E','Material'],['F','Count'],['H','Brand'],['I','UnitPrice'],['J','PriceSource'],['K','Source'],['L','State']]){const cell=otherSheet.getCell(col+r);if(cell.formula)continue;add('review',ref.key+suffix,'',0,cell,otherEquipmentSpec(ref.key+suffix));}
   }
  }else{
   const bom=wb.getWorksheet('成本核算表');if(bom){
    for(const ref of otherEquipmentCatalog){if(String(scalar(bom.getCell('A'+ref.row))||'')!==ref.name||String(scalar(bom.getCell('E'+ref.row))||'')!==ref.unit){warnings.push('成本核算表第'+ref.row+'行无法唯一匹配，未导入。');continue;}
     for(const[col,suffix]of [['B','Model'],['C','Material'],['D','Count'],['F','Brand']]){const cell=bom.getCell(col+ref.row);if(cell.formula)continue;add('review',ref.key+suffix,'',0,cell,otherEquipmentSpec(ref.key+suffix));}
     add('review',ref.key+'State','',0,bom.getCell('A'+ref.row),otherEquipmentSpec(ref.key+'State'),'待核对');
    }
    warnings.push('成本核算表配件仅导入参考明细，配置、数量、选型依据和价格仍需项目确认；不自动把模板数量当作确认数量。');
   }
  }
  const basisSheet=wb.getWorksheet('设计依据');if(basisSheet&&scalar(basisSheet.getCell('A1'))==='卷式膜设计依据'){add('review','designBasis','',0,basisSheet.getCell('B2'),{label:reviewLabel('designBasis'),type:'text',options:['浓缩倍率','回收率']});const key=kind==='scale'?'concentrationFactor':'C12';add('node',key,'',0,basisSheet.getCell(kind==='scale'?'B3':'B4'),spec('node',key,'卷式纳滤'));}
  warnings.push('未能唯一匹配的范围、单位或勾选项将保留为待核对，不会自动写入。实验与工艺参数按所在分区区分。');
 }
 // Restore only explicit declarations from an unchanged, validated package. A declaration
 // remains an input awaiting drawing verification, never a confirmed CAD quantity.
 let preservedLedger=null;
 if(!native){let ledger=null;try{ledger=await readProjectPackage(await JSZip.loadAsync(bytes));}catch(error){if(error.code!=='PROJECT_PROJECTION_CHANGED')throw error;warnings.push('表内数据已修改：旧设备明细内的填写记录不再采用，请核对当前单元格后重新确认。');}
  if(ledger){preservedLedger=ledger;restoreModuleMaterialInputs(records,ledger);
   if(kind==='scale')flagRetainedPumpMaterials(records,ledger);
   const links=ledger.savedReviewInputs?.version===1?caseLinkKeys(ledger.savedReviewInputs.caseLinks):[];const {standardName,productArea}=ledger.savedReviewInputs||{};
   if(links.length||productArea||standardName)savedCaseLinks.push({index:0,keys:links,...(standardName?{standardName}:{}),...(productArea?{productArea}:{})});
   // Original templates expose one of the two independent inputs. Restore the
   // other declared input and selected basis only from an unchanged package.
   // Never derive one branch from the other or override a real worksheet cell.
   for(const [scope,key,raw,f]of [
    ...(ledger.savedProjectInputs?.version===1?['B55','B59'].map(key=>['note',key+'Other',ledger.savedProjectInputs.checklistOtherNotes?.[key],{label:spec('global',key).label+'其他说明',restoreDeclared:true,restoreSource:'项目保存的其他选项说明（原表未修改）'}]):[]),
    ...(ledger.savedProjectInputs?.version===1?['B55','B59'].map(key=>['global',key,ledger.savedProjectInputs.checklists?.[key],{...spec('global',key),restoreDeclared:true,restoreSource:'项目保存的勾选与补充说明（原表未修改）'}]):[]),
    ...(ledger.savedProjectInputs?.version===1?[['global','B31',ledger.savedProjectInputs.specialRequirements,spec('global','B31')],['node','designCapacity',ledger.savedProjectInputs.designCapacity,spec('node','designCapacity','卷式纳滤')]]:[]),
    ...Object.entries(ledger.savedReviewInputs?.version===1?ledger.savedReviewInputs.values||{}:{}).map(([key,raw])=>['review',key,raw,reviewInputSpec(key)]).filter(([, ,raw,f])=>f&&typeof raw==='string'),
    ...allGuidelineFields.map(f=>['review',f.key,ledger.selectionInputs?.[f.key],{...f,type:f.type||'text'}]),
    ...selectionFields.map(f=>['review',f.key,ledger.selectionInputs?.[f.key],{...f,type:f.type||'text'}]),
    ...selectionModelKeys.map(key=>['review',key,ledger.selectionInputs?.[key],{label:reviewLabel(key),type:'text',restoreDeclared:true}]),
    ...cipSourceFields.map(f=>['review',f.key,ledger.selectionInputs?.[f.key],reviewInputSpec(f.key)]),
    ...pumpConnectionKeys.map(key=>['review',key,ledger.selectionInputs?.[key],{label:reviewLabel(key),unit:reviewUnit(key),type:key.endsWith('CasingPressure')?'number':'text',...(key.endsWith('Connection')?{options:pumpConnectionOptions}:key.endsWith('CasingPressure')?{min:0.1}:{} )}]),
    ['node','C12',ledger.design?.recovery,spec('node','C12','卷式纳滤')],
    ['node','concentrationFactor',ledger.design?.concentrationFactor,spec('node','concentrationFactor','卷式纳滤')],
    ...(!ledger.savedReviewInputs?['cores','shells'].map(key=>['review',key,ledger.design?.[key],reviewInputSpec(key)]):[]),
    ['review','designBasis',ledger.designBasis,{label:reviewLabel('designBasis'),type:'text',options:['浓缩倍率','回收率']}],
    ['review','permeateConductivity',ledger.selectionInputs?.permeateConductivity,{label:reviewLabel('permeateConductivity'),type:'number',min:0,preservePrecision:true}],
    ['review','permeateConductivitySource',ledger.selectionInputs?.permeateConductivitySource,{label:reviewLabel('permeateConductivitySource'),type:'text'}]
   ]){
    if(raw===null||raw===undefined||raw==='')continue;const existing=records.find(r=>r.scope===scope&&r.key===key&&r.index===0);if(existing&&!f.restoreDeclared)continue;if(existing){Object.assign(existing,{value:String(raw),valid:!validValue(String(raw),f),issue:validValue(String(raw),f),formula:null,source:f.restoreSource||'项目明确选型输入（区别于规格要求）'});continue;}
    const value=String(raw),issue=validValue(value,f);records.push({id:'item-'+records.length,scope,key,index:0,value,label:f.label,valid:!issue,issue,source:f.restoreSource||'舟知文件保存的独立填写值（未获工程确认）',formula:null});
   }
   if(kind==='scale'&&inactiveLoopSelection(Object.fromEntries(records.filter(r=>r.valid&&['C8','C9'].includes(r.key)).map(r=>[r.key,r.value])),ledger)){
    const retained=records.filter(r=>r.scope==='review'&&r.valid&&/^pump[34](?!Material$|Count$|Standby$)/.test(r.key));
    if(retained.length)warnings.push('本工况无内循环，保留的循环泵参数默认不导入。如需复用，请单独勾选。');
    for(const r of retained){r.inactiveSelection=true;r.source+='（无内循环，未采用）';}
   }
   if(ledger.piping?.inputs&&(ledger.piping.inputs.pipes.length||ledger.piping.inputs.interfaces.length)){const value=JSON.stringify(normalizePiping(ledger.piping.inputs));records.push({id:'item-'+records.length,scope:'review',key:'pipeDetails',index:0,value,label:'已保存的管段与接口配置',valid:true,issue:null,source:'项目内已保存填写数据（待图纸核对）',formula:null});}const bom=wb.getWorksheet('成本核算表');for(const entry of ledger.entries){const declaration=entry.inputDeclaration;if(!declaration)continue;const ref=otherEquipmentCatalog.find(r=>r.row===(entry.legacyRow??entry.row));if(!ref)continue;
   for(const [property,suffix]of [['state','State'],['quantity','Count'],['source','Source'],['model','Model'],['material','Material'],['brand','Brand']]){const raw=declaration[property];if(raw===null||raw===undefined||String(raw).trim()==='')continue;const key=ref.key+suffix,f=otherEquipmentSpec(key),value=String(raw).trim(),issue=validValue(value,f);const existing=records.find(r=>r.scope==='review'&&r.key===key&&r.index===0),source='项目明确填写记录（'+entry.key+'，待图纸核对）';if(existing)Object.assign(existing,{value,valid:!issue,issue,source,formula:null});else if(bom){add('review',key,'',0,bom.getCell('A'+(entry.row||ref.row)),f,value);records.at(-1).source=source;}else records.push({id:'item-'+records.length,scope:'review',key,index:0,value,label:f.label,valid:!issue,issue,source,formula:null});}
  }}
 }
 // Recover legacy origin against the original source's inputs, before the
 // selected target can change pressure/material. A marker alone is insufficient.
 if(!native){const ledger=preservedLedger;
  if(ledger?.piping?.inputs){const inputs=normalizePiping(ledger.piping.inputs),auto=ledger.piping.autoLink,originalValues={},originalNotes={},originalReview={};
   for(const record of records)if(record.valid&&record.index<=0){if(['global','node'].includes(record.scope))originalValues[record.key]=record.value;else if(['note','nodeNote'].includes(record.scope))originalNotes[record.key]=record.value;else if(record.scope==='review')originalReview[record.key]=record.value;}
   originalReview.pipeDetails=JSON.stringify(inputs);
   const same=(a,b)=>JSON.stringify(normalizePiping({pipes:[a],interfaces:[]}).pipes[0])===JSON.stringify(normalizePiping({pipes:[b],interfaces:[]}).pipes[0]),validSnapshot=p=>p.source.startsWith('自动参考选径；')&&p.length===''&&p.flanges===''&&p.clamps==='';
   let snapshots=[],enabled=false;
   if(auto?.enabled===true){enabled=true;const saved=normalizePiping({pipes:auto.snapshots||[],interfaces:[]}).pipes;snapshots=inputs.pipes.filter(p=>validSnapshot(p)&&saved.some(s=>same(p,s)));}
   else {const recovered=resolveCasePipes(originalValues,originalReview,[],originalNotes);snapshots=inputs.pipes.filter(p=>validSnapshot(p)&&recovered.generated.some(s=>same(p,s)));enabled=snapshots.length>0;}
   if(enabled)savedPipingOrigins.push({index:0,enabled:true,pipes:snapshots});
  }
 }
 // A stored automatic binding is provenance, not an independent manual
 // declaration. Keep the original cell/record reference available for review.
 for(const saved of savedCaseLinks)for(const key of saved.keys){const r=records.find(r=>r.scope==='review'&&r.index===saved.index&&r.key===key);if(r?.valid){r.inputOrigin='linked-calculation';r.originalSource=r.source;r.source='原项目保存的计算关联结果（非独立手填或厂家确认；导入后按已选字段核对关联）；'+(/^[^!]+![A-Z]+\d+$/.test(r.source)?r.source:'字段 '+key);}}
 const duplicates=new Set();for(const r of records){const key=[r.scope,r.index,r.key].join(':');if(duplicates.has(key))throw Error('同一字段在文件中重复，请先消除歧义');duplicates.add(key);}
 // An unchanged export carries provisional design power. Recompute it on
 // import instead of freezing it as a user's motor selection.
 const automatic={...preservedLedger?.dutySelection?.powers,...preservedLedger?.dutySelection?.heads};
 if(automatic)for(let i=records.length-1;i>=0;i--){
  if(records[i].scope==='review'&&Object.hasOwn(automatic,records[i].key))records.splice(i,1);
 }
 if(!records.length)throw Error('没有识别到可填写的参数');return {analysisRevision:STEP_ONE_ANALYSIS_REVISION,native,routeTypes,records,warnings,savedCaseLinks,savedPipingOrigins};
}
export function previewImport(analysis,input,config={}){
 const draft=normalizeStepOne(input),nodes=active(draft);let targetIndex=0,types=analysis.routeTypes.length?analysis.routeTypes:nodes.map(n=>n.type);
 if(!analysis.native){targetIndex=config.targetNodeId?nodes.findIndex(n=>n.id===config.targetNodeId):nodes.length;if(targetIndex<0)throw Error('目标工艺节点不存在');const type=targetIndex<nodes.length?nodes[targetIndex].type:config.newType;if(!moduleTypes.includes(type))throw Error('请选择导入的目标工艺节点或新节点工艺类型');types=[...nodes.map(n=>n.type)];types[targetIndex]=type;}
 if(analysis.research&&!['卷式纳滤','卷式反渗透'].includes(types[targetIndex]))throw Error('这份研发需求表只适用于卷式纳滤或卷式反渗透，请选择对应模块');
 const routeChange=types.length!==nodes.length||types.some((t,i)=>t!==nodes[i]?.type),rows=[];
 for(const original of analysis.records){const r=!analysis.native&&original.scope==='global'&&original.key==='labProcess'?{...original,scope:'node',key:'processRequirement',label:'工艺要求与说明'}:!analysis.native&&moduleScopedKeys.has(original.key)&&['global','note'].includes(original.scope)?{...original,scope:original.scope==='global'?'node':'nodeNote'}:original;const index=analysis.native?r.index:targetIndex,type=types[index],node=nodes[index];let current='';
  if(r.scope==='global')current=draft.values[r.key]||'';else if(r.scope==='note')current=draft.notes[r.key]||'';else if(r.scope==='point'){const[i,j]=r.key.split('-').map(Number);current=draft.points[i]?.[j]||'';}else if(node?.type===type)current=r.scope==='node'?node.values[r.key]||'':r.scope==='nodeNote'?node.notes[r.key]||'':r.scope==='equipment'?node.review?.equipment?.inputs?.[r.key]||'':node.review?.values?.[r.key]||'';
  if(node&&moduleScopedKeys.has(r.key)&&['node','nodeNote'].includes(r.scope)){const m=moduleConditions(node,draft.values,draft.notes);current=(r.scope==='node'?m.values:m.notes)[r.key]||'';}
  const f=r.scope==='node'?moduleFields(type).find(f=>f.cell===r.key):null,issue=r.scope==='node'?!f?'该工艺不包含此参数':validValue(r.value,f):r.scope==='review'&&!guidelineFields(type).some(f=>f.key===r.key)&&!['卷式纳滤','卷式反渗透'].includes(type)?'该工艺的设计核对尚未开放':r.scope==='equipment'&&type!=='中空超滤'?'该工艺不采用中空膜设备核对':r.issue;
  rows.push({...r,index,type,current,valid:r.valid&&!issue,issue:issue||r.issue,conflict:nonempty(current)&&current!==r.value,selected:r.valid&&!issue&&!r.inactiveSelection&&!nonempty(current)});
 }
 return {rows,routeTypes:types,routeChange,targetIndex,warnings:analysis.warnings};
}
export function applyImport(analysis,input,config,selectedIds,replaceRoute){
 const preview=previewImport(analysis,input,config);if(!Array.isArray(selectedIds)||!selectedIds.length||selectedIds.length>2000||new Set(selectedIds).size!==selectedIds.length)throw Error('请选择需要填写的参数');
 const chosen=selectedIds.map(id=>{const row=preview.rows.find(r=>r.id===id);if(!row?.valid)throw Error('选择了无效或待核对的参数');return row;});
 if(preview.routeChange&&chosen.some(r=>['node','nodeNote','review','equipment'].includes(r.scope))&&!replaceRoute)throw Error('工艺路线不同，请确认路线调整后再导入');const d=normalizeStepOne(input),old=active(d);
 if(preview.routeChange&&replaceRoute){d.processRoutes.nodes=preview.routeTypes.map((type,i)=>old[i]?.type===type?old[i]:{id:uid(),type,values:analysis.native?{}:Object.fromEntries([...moduleScopedKeys].map(k=>[k,''])),notes:{},review:{},drafts:{}});d.values.F5=String(preview.routeTypes.length);}
 for(const r of chosen){if(r.scope==='global')d.values[r.key]=r.value;else if(r.scope==='note')d.notes[r.key]=r.value;else if(r.scope==='point'){const[i,j]=r.key.split('-').map(Number);while(d.points.length<=i)d.points.push(['','','']);d.points[i][j]=r.value;}else{const n=d.processRoutes.nodes[r.index];if(r.scope==='node'){if(r.key==='F11')delete n.review.productArea;n.values[r.key]=r.value;}else if(r.scope==='nodeNote')n.notes[r.key]=r.value;else if(r.scope==='equipment'){n.review.equipment||={version:1,inputs:{},sections:{}};n.review.equipment.inputs[r.key]=r.value;}else{n.review.values||={};n.review.values[r.key]=r.value;if(r.key==='pipeDetails'){delete n.review.casePipes;delete n.review.casePipeAuto;}if(n.review.caseLinks)n.review.caseLinks=caseLinkKeys(n.review.caseLinks).filter(k=>k!==r.key);}}}
 if(analysis.research){
  const node=d.processRoutes.nodes[preview.targetIndex],r=node?.review?.values||{};
  const matched=node&&matchedSchedule(node.values,r);
  const derived=chosen.filter(x=>x.scheduleBasis);
  if(derived.some(x=>x.scheduleBasis!==matched?.match.name))throw Error('选用配套清单时须同时采用匹配的提资工况和排列，或取消勾选配套清单项');
  for(const i of [11,35,47])if(derived.some(x=>x.key.startsWith('bom'+i))&&!r['bom'+i+'Source']?.startsWith(matched.match.name+' 同标准号'))throw Error('请同时选择配套物料的来源');
  if(derived.some(x=>['rawTankCount','bom52Material'].includes(x.key))&&(node.values.C25!=='需要'||+node.values.C7!==matched.tank))throw Error('请同时核对清洗罐配置和容积');
  const accepted=preview.rows.filter(x=>['processRequirement','F7','F10','F11','F13','F14','C8','C9','C10','C11','C15','concentrationFactor','cores','shells','groupsA','shellsA','loopGroups','loopFlowA','designBasis'].includes(x.key));
  if(matched?.match.eligible&&accepted.every(x=>x.valid&&(selectedIds.includes(x.id)||x.current===x.value))){
   const proposed=standardProposals(node.values,r,matched.match.name);
   node.review.standardName=matched.match.name;
   node.review.caseLinks=caseLinkKeys([...(node.review.caseLinks||[]),...Object.keys(proposed.values).filter(k=>k.startsWith('pump')&&!r[k])]);
  }
 }
 // Restore a saved link only when the user selected that target and its
 // current dependencies reproduce the saved value. Partial/edited imports must
 // not turn a manual value into a different computed value.
 for(const saved of analysis.savedCaseLinks||[]){const index=analysis.native?saved.index:preview.targetIndex,n=d.processRoutes.nodes[index];if(!n||!['卷式纳滤','卷式反渗透'].includes(n.type))continue;
  const complete=preview.rows.filter(r=>r.index===index&&r.valid&&!r.inactiveSelection&&['node','nodeNote','review'].includes(r.scope)).every(r=>selectedIds.includes(r.id)),candidates=caseLinkKeys(saved.keys).filter(key=>chosen.some(r=>r.index===index&&r.scope==='review'&&r.key===key)||complete&&!n.review.values?.[key]),plan=deriveCaseWorkflow({...d.values,...n.values,...moduleConditions(n,d.values,d.notes).values},n.review.values||{},candidates,null,complete?saved.standardName:null);
  if(complete&&saved.standardName)n.review.standardName=saved.standardName;
  if(complete&&saved.productArea&&n.values.F11===saved.productArea)n.review.productArea=saved.productArea;
  const restored=candidates.filter(key=>plan.proposals[key]!==undefined?plan.proposals[key]===n.review.values?.[key]:complete&&!n.review.values?.[key]);if(restored.length)n.review.caseLinks=caseLinkKeys([...(n.review.caseLinks||[]),...restored]);
 }
 for(const saved of analysis.savedPipingOrigins||[]){const index=analysis.native?saved.index:preview.targetIndex,n=d.processRoutes.nodes[index];if(!n||!['卷式纳滤','卷式反渗透'].includes(n.type))continue;
  const selected=chosen.some(r=>r.index===index&&r.scope==='review'&&r.key==='pipeDetails'),complete=preview.rows.filter(r=>r.index===index&&r.valid&&!r.inactiveSelection&&['node','nodeNote','review'].includes(r.scope)).every(r=>selectedIds.includes(r.id));
  if(!selected&&!(complete&&!n.review.values?.pipeDetails))continue;
  const current=normalizePiping(n.review.values?.pipeDetails);n.review.casePipes=(saved.pipes||[]).filter(p=>current.pipes.some(c=>JSON.stringify(c)===JSON.stringify(p)));n.review.casePipeAuto=saved.enabled===true;
 }
 d.tab='project';return normalizeStepOne(d);
}

export async function exportStepOneFile(input,kind){
 const d=normalizeStepOne(input);if(!documentKinds[kind])throw Error('文件类型无效');const wb=new ExcelJS.Workbook();wb.creator='舟知';wb.calcProperties.fullCalcOnLoad=true;
 const project=wb.addWorksheet('项目与选配'),process=wb.addWorksheet('工艺设计参数'),review=kind==='scale'?wb.addWorksheet('设计核对'):null,data=wb.addWorksheet('填写数据');
 data.addRow(['舟知步骤一文件',1,documentKinds[kind]]);data.addRow(['填写值可直接编辑，上传后预览并确认；空白不会覆盖已有参数。']);data.addRow(['分区','流程序号','工艺模块','参数','单位','填写值','说明','字段编号']);data.getColumn(8).hidden=true;data.mergeCells('A2:G2');data.getCell('B1').numFmt='0';
 const refs=new Map(),rowMeta=[];
 const add=(scope,key,index,type,f,value,note='')=>{let typed=f?.type==='number'&&value?.trim()!==''&&Number.isFinite(Number(value))?Number(value):value||null;if(f?.type==='date'&&/^\d{4}-\d{2}-\d{2}$/.test(value||''))typed=Date.parse(value+'T00:00:00Z')/86400000+25569;if(f?.checklist&&value){const c=JSON.parse(value);typed=c.selected.join('；')+(c.notes?'\n补充说明：'+c.notes:'');}const row=data.addRow([groups[f?.group]||scope,index>=0?index+1:null,type||null,f?.label||key,f?.unit||null,typed,note||null,scope+':'+key]);row.getCell(6).numFmt=f?.type==='number'?'0.0':f?.type==='date'?'yyyy-mm-dd':'@';const r=ref(data.name,'F'+row.number);refs.set([scope,index,key].join(':'),r);rowMeta.push({scope,key,index,type,f,row});return r;};
 for(const f of globals){if(f.cell==='F5'||moduleScopedKeys.has(f.cell))continue;add('global',f.cell,-1,'',f,d.values[f.cell]);if(nonempty(d.notes[f.cell]))add('note',f.cell,-1,'',{label:f.label+'备注',group:f.group},d.notes[f.cell]);if(nonempty(d.notes[f.cell+'Other']))add('note',f.cell+'Other',-1,'',{label:f.label+'其他备注',group:f.group},d.notes[f.cell+'Other']);}
 const nodes=active(d);nodes.forEach((n,i)=>{for(const field of moduleFields(n.type)){const f={...field,unit:field.unit||({deviceCount:'台',designCapacity:'m³/h'}[field.cell]||'')};add('node',f.cell,i,n.type,f,moduleScopedKeys.has(f.cell)?moduleConditions(n,d.values,d.notes).values[f.cell]:n.values[f.cell]);};for(const[k,v]of Object.entries({...n.notes,...moduleConditions(n,d.values,d.notes).notes}))if(nonempty(v))add('nodeNote',k,i,n.type,{label:(moduleFields(n.type).find(f=>f.cell===k)?.label||k)+'备注'},v);if(['卷式纳滤','卷式反渗透'].includes(n.type))for(const k of coilReviewKeys.filter(k=>!k.startsWith('sel_')))add('review',k,i,n.type,{label:reviewLabel(k),unit:reviewUnit(k),type:reviewInputSpec(k)?.type||selectionFields.find(f=>f.key===k)?.type||(selectionFieldKeys.includes(k)?'text':otherEquipmentSpec(k)?.type||(/(?:Model|Material|Brand|Name|Source|Connection|ConnectionNote)$|^(arrangementNote|designBasis)$/.test(k)?'text':'number'))},n.review?.values?.[k]);for(const f of guidelineFields(n.type))add('review',f.key,i,n.type,{...f,type:f.type||'text'},n.review?.values?.[f.key]);if(n.type==='中空超滤')for(const[k,v]of Object.entries(n.review?.equipment?.inputs||{})){const f=equipmentSpec(k);if(f)add('equipment',k,i,n.type,f,v);}});
 d.points.forEach((p,i)=>{if(p.some(nonempty))p.forEach((v,j)=>add('point',i+'-'+j,-1,'',{label:`实验点位${i+1} ${['浓缩倍数','通量','压力'][j]}`,type:'number',unit:['倍','LMH','bar'][j]},v));});
 const title=(s,text)=>{const row=s.addRow([text]);s.mergeCells(row.number,1,row.number,4);row.font={name:'Microsoft YaHei',size:16,bold:true,color:{argb:'FF183747'}};row.height=30;};
 const heading=(s,text)=>{const row=s.addRow([text]);s.mergeCells(row.number,1,row.number,4);row.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FFE7F7FB'}};row.font={name:'Microsoft YaHei',size:11,bold:true};row.height=24;};
 const linked=(s,label,r,unit='',note='')=>{let cached=r?(data.getCell(r.split('!')[1]).value??''):'';let expression=r;if(typeof cached==='string'&&/[\r\n]/.test(cached)){expression=`SUBSTITUTE(SUBSTITUTE(${r},CHAR(13),""),CHAR(10),"；")`;cached=cached.replaceAll('\r','').replaceAll('\n','；');}const row=s.addRow([label,r?{formula:`IF(${r}="","",${expression})`,result:cached}:null,unit||null,note||null]);return row;};

 if(review){title(review,'设备设计核对');if(!nodes.length)review.addRow(['填写状态','尚未选择工艺节点']);}
 const issues=stepOneIssues(d);title(project,(d.values.B4||'项目')+' '+documentKinds[kind]);project.addRow(['填写状态',issues.length?`${issues.length}项待补充`:'步骤一填写完整']);project.addRow(['工艺路线',nodes.map((n,i)=>`${i+1}. ${n.type}`).join(' → ')||'待填写']);project.addRow(['说明','浓缩倍率与回收率分别计算；本文件不代表设备选型或工程审批完成。']);
 let prior='';for(const item of rowMeta.filter(r=>r.index===-1)){const group=groups[item.f?.group]||'补充信息';if(group!==prior){heading(project,group);prior=group;}const r=linked(project,item.f?.label||item.key,refs.get([item.scope,item.index,item.key].join(':')),item.f?.unit||'');if(item.f?.type==='date')r.getCell(2).numFmt='yyyy-mm-dd';}
 title(process,'逐流程工艺设计参数');process.addRow(['说明','每个流程独立填写；计算结果仅由本流程输入计算，不跨节点混用。']);
 for(const[n,i]of nodes.map((n,i)=>[n,i])){
  heading(process,`流程${i+1} ${n.type}`);const nr=k=>refs.get(['node',i,k].join(':'));
  for(const f of moduleFields(n.type)){const row=linked(process,f.label,nr(f.cell),f.unit||({deviceCount:'台',designCapacity:'m³/h'}[f.cell]||''),f.hint||'');}
  const outputs=catalog.publicCatalog.profiles[n.type]?calculatePublicModule(catalog.publicCatalog.profiles[n.type].kind,n.values).outputs:pressureResults(n.values);
  const outRefs=addCalculationRows(process,n,nr,outputs,heading);if(review){heading(review,`流程${i+1} ${n.type} 设计核对`);if(n.type==='中空超滤'){review.addRow(['核对范围','按本节点登记的设备选型条件填写；此处不套用卷式膜泵表。']);for(const item of rowMeta.filter(r=>r.scope==='equipment'&&r.index===i))linked(review,item.f.label,refs.get(['equipment',i,item.key].join(':')),item.f.unit||'');}else if(!['卷式纳滤','卷式反渗透'].includes(n.type))review.addRow(['设计核对','待完善，当前导出仅保留本流程参数']);else{
   heading(review,'膜壳及膜数量设计');for(const k of ['cores','shells']){const r=refs.get(['review',i,k].join(':'));linked(review,reviewLabel(k),r,reviewUnit(k));}
   const selected=coilReviewResults(outputs,n.review?.values),basisRef=refs.get(['review',i,'designBasis'].join(':'));linked(review,reviewLabel('designBasis'),basisRef);
   const selectResult=(label,factor,recovery,cached)=>{const row=review.addRow([label,null]);row.getCell(2).value={formula:`IF(${basisRef}="浓缩倍率",${outRefs[factor]},IF(${basisRef}="回收率",${outRefs[recovery]},""))`,result:cached??''};return ref(review.name,'B'+row.number);};
   const need=selectResult('本次计算膜数量','factorCount','F16',selected.membranes),area=selectResult('本次所需膜面积','factorArea','F15',selected.area),cores=refs.get(['review',i,'cores'].join(':')),shells=refs.get(['review',i,'shells'].join(':')),element=nr('F11');
   const cached=address=>{const m=address?.match(/^'([^']+)'!([A-Z]+[0-9]+)$/);if(!m)return null;const v=wb.getWorksheet(m[1]).getCell(m[2]).value;return typeof v==='number'?v:typeof v?.result==='number'?v.result:null;};
   const calc=(label,terms,expression,unit,result='')=>{const row=review.addRow([label,null,unit]);if(terms.every(Boolean)){const numbers=terms.map(cached),ready=numbers.every(v=>v!==null&&(label==='富裕膜面积'?v>=0:v>0));row.getCell(2).value={formula:`IF(AND(COUNT(${terms.join(',')})=${terms.length},${terms.map(t=>t+(label==='富裕膜面积'?'>=0':'>0')).join(',')}),${expression},"")`,result:ready?result:''};}return ref(review.name,'B'+row.number);};
   const number=k=>{const v=n.review?.values?.[k];return typeof v==='string'&&v.trim()!==''&&Number.isFinite(Number(v))?Number(v):null;},product=(a,b)=>a!==null&&b!==null?a*b:null;
   const selectedCount=product(number('cores'),number('shells')),selectedArea=product(selectedCount,Number(n.values.F11)||null);
   calc('计算膜壳数量',[need,cores],`ROUNDUP(${need}/${cores},0)`,'支',selected.recommendedShells??'');const count=calc('设计膜数量',[cores,shells],`${cores}*${shells}`,'支',selectedCount??''),designArea=calc('设计膜总面积',[count,element],`${count}*${element}`,'m²',selectedArea??'');calc('富裕膜面积',[designArea,area],`${designArea}-${area}`,'m²',selectedArea!==null&&selected.area!==null?selectedArea-selected.area:'');
   for(const[section,keys]of [['卷式膜泵参数设计',coilReviewKeys.filter(k=>!k.startsWith('pump')&&!k.startsWith('sim')&&!['cores','shells','designBasis'].includes(k))],['卷式膜泵选型',coilReviewKeys.filter(k=>k.startsWith('pump'))],['分组模拟',coilReviewKeys.filter(k=>k.startsWith('sim'))]]){heading(review,section);if(!keys.length)review.addRow(['填写状态','待填写']);for(const k of keys)if(reviewField(k))linked(review,reviewLabel(k),refs.get(['review',i,k].join(':')),reviewUnit(k));
    if(section==='卷式膜泵参数设计'){
     const r=k=>refs.get(['review',i,k].join(':')),dynamic=(label,rs,expr,unit,cached='')=>{const row=review.addRow([label,null,unit]);row.getCell(2).value={formula:`IF(COUNT(${rs.join(',')})=${rs.length},${expr},"")`,result:cached??''};return ref(review.name,'B'+row.number);};
     dynamic('单组循环流量一',[r('shellsA'),r('loopFlowA')],`${r('shellsA')}*${r('loopFlowA')}`,'m³/h',product(number('shellsA'),number('loopFlowA')));
     const model=nr('F10'),flowB=coilModelSelection(n.values.F10).recommended,row=review.addRow(['单支膜壳循环流量二',null,'m³/h']);
     row.getCell(2).value={formula:coilLoopFormula(model),result:flowB??''};
     const flowRef=ref(review.name,'B'+row.number);dynamic('单组循环流量二',[r('shellsB'),flowRef],`${r('shellsB')}*${flowRef}`,'m³/h',product(number('shellsB'),flowB));
     dynamic('进料流量（2倍点通量）',[designArea,r('twofoldFlux')],`${designArea}*${r('twofoldFlux')}/1000`,'m³/h',product(selectedArea,number('twofoldFlux'))===null?'':selectedArea*number('twofoldFlux')/1000);
     dynamic('进料流量（平均通量）',[designArea,nr('F7')],`${designArea}*${nr('F7')}/1000`,'m³/h',selectedArea===null?'':selectedArea*Number(n.values.F7)/1000);dynamic('进料流量（清洗流量）',[count],count,'m³/h',selectedCount);
    }
    if(section==='分组模拟'){
     let previousRef=null,previousValue=null;const r=k=>refs.get(['review',i,k].join(':'));
     const result=(label,rs,expr,cached)=>{const row=review.addRow([label,null,'m³/h']);row.getCell(2).value={formula:`IF(COUNT(${rs.join(',')})=${rs.length},${expr},"")`,result:cached??''};return ref(review.name,'B'+row.number);};
     for(let j=0;j<3;j++){const feedValue=j===0?number('simFeed0'):previousValue!==null&&number('simWater'+j)!==null?previousValue+number('simWater'+j):null;
      const feedRef=j===0?r('simFeed0'):result(`第${j+1}组进料流量`,[previousRef,r('simWater'+j)],`${previousRef}+${r('simWater'+j)}`,feedValue);
      const fluxKey=j===0?'simFlux0':'simDiscounted'+j,permeate=product(number('simArea'+j),number(fluxKey)),permeateValue=permeate===null?null:permeate/1000;
      const permeateRef=result(`第${j+1}组透析流量`,[r('simArea'+j),r(fluxKey)],`${r('simArea'+j)}*${r(fluxKey)}/1000`,permeateValue);previousValue=feedValue!==null&&permeateValue!==null?feedValue-permeateValue:null;
      previousRef=result(`第${j+1}组浓缩液流量`,[feedRef,permeateRef],`${feedRef}-${permeateRef}`,previousValue);
     }
    }
}
  }}
 }
 for(const s of wb.worksheets){s.views=[{showGridLines:false,state:'frozen',ySplit:s===data?3:1}];s.properties.defaultRowHeight=24;s.columns.forEach((c,i)=>{if(!c.hidden)c.width=s===data?[20,10,18,30,14,48,40][i]||12:[34,54,16,62][i]||15;});s.eachRow(row=>{row.eachCell({includeEmpty:true},c=>{c.font={name:'Microsoft YaHei',size:11,...c.font};c.alignment={vertical:'middle',wrapText:true,...c.alignment};c.border={top:{style:'hair',color:{argb:'FFDCE6ED'}},bottom:{style:'hair',color:{argb:'FFDCE6ED'}}};if((typeof c.value==='number'||c.formula)&&(!c.numFmt||c.numFmt==='General'))c.numFmt='0.0';});const text=[...Array(Math.min(s.columnCount,8))].map((_,i)=>String(row.getCell(i+1).text||''));row.height=Math.max(row.height||24,24*Math.max(1,...text.map((x,i)=>Math.ceil(x.length/(s===data?[12,8,12,18,10,30,26][i]||12:[20,32,12,38][i]||15)))));});s.eachRow(row=>{const c=row.getCell(1);if(c.isMerged&&c.master.address===c.address){const columns=s===data?7:4,width=s.columns.slice(0,columns).reduce((a,c)=>a+(c.width||12),0),font=c.font?.size||11;row.height=Math.max(font===16?30:26,24*Math.ceil(String(c.value||'').length/(width/2*11/font)));}});s.pageSetup={paperSize:9,orientation:'landscape',printTitlesRow:s===data?'1:3':'1:1',fitToPage:true,fitToWidth:1,fitToHeight:0};}
 // Keep the input table last and visible: it is the editable authority for every linked output.
 return Buffer.from(await wb.xlsx.writeBuffer());
}
