import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import {evaluateCoilSelection,feedSelectionDemand,selectionInputIssues} from '../shared/membrane-selection-engine.mjs';
import {pipeSizeCandidates,wallLookup} from '../shared/membrane-piping.mjs';
import {fillStepOneTemplate} from '../server/membrane-step-one-template.mjs';
import {analyzeStepOneFile,previewImport,applyImport,exportStepOneFile} from '../server/membrane-step-one-files.mjs';
import {readFlowSources} from '../server/membrane-flow-plan.mjs';
import {auditEngineering} from '../server/membrane-flow-engineering.mjs';
import {flowFormulaValue} from '../server/membrane-flow-formula.mjs';
const fixture=()=>JSON.parse(fs.readFileSync(new URL('./fixtures/membrane-project-equipment.json',import.meta.url)));
const template=kind=>fs.readFileSync(new URL('../server/templates/membrane-step-one/'+kind+'.xlsx',import.meta.url));
const values={C8:'批次式',F10:'Synthetic-8040C-V2',F11:'37.2',F7:'22.5',F14:'40',F21:'FRP'};
const review={shells:'6',cores:'4',twofoldFlux:'18',pump0Flow:'80.4',pump0Count:'1',loopFlowA:'14',cipFlow:'150.5'};
const evaluate=(v={},r={},notes={})=>evaluateCoilSelection({...values,...v},{...review,...r},notes);
const check=(result,id)=>result.checks.find(c=>c.id===id);

test('按应用筛选膜壳默认条件，区分高悬浮与高压进料质量，不把默认配置判为厂家批准',()=>{
 const ordinary=check(evaluate({}, {selectionApplication:'工业物料',selectionHighSolids:'否'}),'housing-options');assert.deepEqual(ordinary.candidates.map(c=>c.cores),[4]);
 assert.deepEqual(check(evaluate({}, {selectionApplication:'工业物料',selectionHighSolids:'是'}),'housing-options').candidates.map(c=>c.cores),[4,3]);
 assert.deepEqual(check(evaluate({F14:'63'},{selectionApplication:'工业物料',selectionHighSolids:'是'}),'housing-options').candidates.map(c=>c.cores),[6]);
 assert.deepEqual(check(evaluate({F14:'63'},{selectionApplication:'工业物料',selectionPoorFeed:'是'}),'housing-options').candidates.map(c=>c.cores),[6,4]);
 const sanitary=check(evaluate({}, {selectionApplication:'食品/卫生级'}),'housing-options');assert.equal(sanitary.candidates[0].material,'不锈钢');assert.equal(sanitary.status,'conflict');assert.equal(sanitary.blocking,false);
 assert.equal(check(evaluate({F14:'10'},{selectionApplication:'水处理',selectionHotSanitation:'是'}),'housing-options').candidates[0].material,'不锈钢');
 assert.equal(check(evaluate({F14:'15'},{selectionApplication:'水处理',selectionHotSanitation:'是'}),'housing-options').status,'pending');
 assert.equal(evaluate().engineeringApproved,false);
 assert.equal(evaluateCoilSelection(values,review,{}, {moduleType:'陶瓷超滤'}).applicable,false);
});
test('压力档、膜壳额定耐压和单芯压差独立校核，保留厂家版本缺失',()=>{
 assert.equal(check(evaluate({F14:'39.5'}),'pressure-grade').value,40);
 assert.equal(check(evaluate({F14:'161'}),'pressure-grade').value,null);
 assert.equal(check(evaluate({}, {housingRating:'25'}),'housing-rating').status,'conflict');
 assert.equal(check(evaluate({}, {housingRating:'40'}),'housing-rating').status,'pending');
 assert.equal(check(evaluate({}, {housingRating:'40',housingBasis:'Synthetic manufacturer input rev1'}),'housing-rating').status,'pass');
 assert.equal(check(evaluate({}, {elementPressureDrop:'1.1'}),'element-drop').status,'conflict');
 assert.equal(check(evaluate({}, {elementPressureDrop:'1'}),'element-drop').status,'pass');
});
test('水力规格筛选与已填膜型号冲突可识别，未知型号不推分离性能',()=>{
 const chosen=evaluate({}, {selectionGeometry:'8040F',selectionChannel:'V2'});assert.deepEqual(check(chosen,'coil-hydraulic-options').candidates.map(c=>[c.recommended,c.maximum]),[[11,20]]);assert(chosen.hardConflicts.some(c=>c.id==='coil-filter-conflict'));
 assert.equal(check(evaluate({}, {loopFlowA:'23.1'}),'coil-flow-limit').status,'conflict');
 assert.equal(check(evaluate({F10:'unknown'}),'coil-flow-limit').status,'pending');
 assert.equal(check(evaluate(),'membrane-performance').status,'pending');
});
test('批次供液系数可明确选3至5，平均和两倍点同时约束，空白只沿用原计算书4倍',()=>{
 const d=feedSelectionDemand(values,{...review,feedAverageFactor:'3.5'});assert.equal(d.average,70.308);assert(Math.abs(d.initial-32.1408)<1e-9);assert.equal(d.required,70.308);
 assert.equal(feedSelectionDemand(values,review).factor,4);
 assert.equal(check(evaluate({}, {feedAverageFactor:'3.5',pump0Flow:'70'}),'feed-duty').status,'conflict');
 assert.equal(feedSelectionDemand(values,{...review,twofoldFlux:''}).required,null);
 assert(selectionInputIssues({feedAverageFactor:'2.9'}).length);
 assert(selectionInputIssues({density:'1000.11'}).length);
});
test('管径候选以实际系列内径核算，只筛同PN同系列，缺条件不默认选径',()=>{
 const p={id:'P001',link:'membrane-in',size:'DN100',pressure:'PN40',material:'316L',source:'Synthetic duty125 rev1',owner:'我方',productionClass:'L',productionFlow:'125',cipClass:'P',cipFlow:'0'};
 const candidates=pipeSizeCandidates(p);assert.equal(candidates.candidates[0].size,'DN100');assert.equal(candidates.candidates[0].innerDiameter,108.3);assert(candidates.candidates.every(c=>c.size.startsWith('DN')&&c.pressure==='PN40'));
 assert.equal(wallLookup('DN100','PN40').outerDiameter,114.3);
 assert.equal(pipeSizeCandidates({...p,pressure:''}).status,'pending');assert.equal(pipeSizeCandidates({...p,source:''}).status,'pending');
 const permeate=pipeSizeCandidates({...p,link:'product-out',productionClass:'L'});assert.equal(permeate.candidates.length,0);
});
test('过滤器同时覆盖生产和清洗，膜流道限制实际精度而非模板型号',()=>{
 const p=check(evaluate(),'filter-capacity');assert.equal(p.value,6);assert.equal(p.configuration,'单袋式');
 assert.equal(check(evaluate({}, {cipFlow:''}),'filter-capacity').value,null);
 assert.equal(check(evaluate({}, {bom11Model:'25μm'}),'filter-precision').status,'conflict');
 assert.equal(check(evaluate({}, {bom11Model:'5μm'}),'filter-precision').status,'pass');
 assert.equal(check(evaluate({}, {bom11Model:'多袋式 5μm'}),'filter-housing').status,'conflict');
});
test('液糖阀座与阀板检查需要明确工况，不能借泵材质或密封材质判断',()=>{
 const partial=evaluate({F26:'EPDM'}, {selectionMedium:'液糖',selectionValveSeat:'EPDM'});assert.equal(check(partial,'sugar-seat').status,'pending');assert.equal(partial.requirements.some(r=>r.role==='valve'),false);
 const bad=evaluate({}, {selectionMedium:'液糖',selectionSugarDuty:'是',selectionValveSeat:'EPDM',selectionDiscPolished:'否'});assert(bad.hardConflicts.some(c=>c.id==='sugar-seat'));assert(bad.hardConflicts.some(c=>c.id==='sugar-disc'));
 const good=evaluate({F26:'EPDM'},{selectionMedium:'液糖',selectionSugarDuty:'是',selectionValveSeat:'PTFE',selectionDiscPolished:'是'});assert.equal(check(good,'sugar-seat').status,'pass');assert.equal(check(good,'sugar-disc').status,'pass');
});
test('罐底对夹连接冲突只定位对应阀门，不禁用其他管路对夹阀',()=>{
 assert.equal(check(evaluate({}, {bom56Model:'对夹蝶阀'}),'tank-valve').status,'conflict');
 assert.equal(check(evaluate({}, {bom47Model:'对夹双瓣止回阀',bom56Model:'法兰球阀'}),'tank-valve').status,'pass');
 assert.equal(check(evaluate({}, {selectionCheckBore:'32',selectionCheckNominal:'50',selectionDualPlateAvailable:'否'}),'check-valve-structure').status,'pending');
 assert.deepEqual(check(evaluate({}, {selectionCheckBore:'32',selectionCheckNominal:'40',selectionDualPlateAvailable:'否'}),'check-valve-structure').candidates,['升降式']);
});
test('透析电导率排除已选电磁型，进料电导率与缺依据不能替代',()=>{
 assert.equal(check(evaluate({labConductivity:'1000'},{permeateConductivity:'4.9',permeateConductivitySource:'Synthetic permeate measurement rev1',bom48Model:'电磁流量计'}),'flowmeter-type').status,'conflict');
 assert.equal(check(evaluate({}, {permeateConductivity:'5',permeateConductivitySource:'Synthetic rev1',bom48Model:'电磁流量计'}),'flowmeter-type').status,'pass');
 assert.equal(check(evaluate({}, {permeateConductivity:'0',bom48Model:'电磁流量计'}),'flowmeter-type').status,'pending');
});
test('循环泵入口压力换算使用同工况密度和上游扬程，不用系统上限或水密度补空',()=>{
 const r={density:'1000',selectionHeadBasis:'Synthetic same production point rev1',pump0Head:'30',pump1Head:'120',pump3CasingPressure:'10'};
 const row=check(evaluate({},r),'loop-inlet-pressure');assert(Math.abs(row.value-14.709975)<1e-7);assert.equal(row.status,'conflict');
 assert.equal(check(evaluate({}, {...r,density:''}),'loop-inlet-pressure').value,null);
 assert.equal(check(evaluate({}, {...r,selectionHeadBasis:''}),'loop-inlet-pressure').status,'pending');
});
test('仪表默认与高压边界保留例外，不将建议当硬性厂家定型',()=>{
 assert.equal(check(evaluate({}, {bom6Model:'轴向压力表'}),'gauge-mount').status,'conflict');assert.equal(check(evaluate({}, {bom6Model:'轴向压力表'}),'gauge-mount').blocking,false);
 assert.equal(check(evaluate({}, {bom39Model:'本阀选型压力40bar',selectionValveNoise:'80'}),'high-pressure-valve').status,'not-applicable');
 assert.equal(check(evaluate({F14:'40.1'},{bom39Model:'本阀选型压力40.1bar',selectionValveNoise:'80'}),'high-pressure-valve').status,'conflict');
 assert.equal(check(evaluate({}, {selectionJacket:'是',selectionProbeLength:'50'}),'temperature-probe').value,null);
});
test('原格式两表保存独立选型输入，上传指定节点可恢复；规模表明确系数重算不新增表',async()=>{
 const d=fixture(),node=d.processRoutes.nodes[0];Object.assign(node.review.values,{feedAverageFactor:'3.5',selectionApplication:'工业物料',selectionMedium:'液糖',selectionSugarDuty:'是',selectionValveSeat:'PTFE',selectionDiscPolished:'是',density:'1000',selectionHeadBasis:'Synthetic rev1',housingRating:'40',housingBasis:'Synthetic housing input rev1'});
 for(const kind of ['proposal','scale']){
  const output=await fillStepOneTemplate(template(kind),d,kind,{nodeId:node.id,originalSheetsOnly:true}),zip=await JSZip.loadAsync(output.bytes),book=new ExcelJS.Workbook();await book.xlsx.load(output.bytes);assert.equal(book.worksheets.length,kind==='scale'?5:2);
  const analysis=await analyzeStepOneFile(output.bytes,kind);for(const key of ['feedAverageFactor','selectionApplication','selectionMedium','selectionSugarDuty','selectionValveSeat','density','housingRating'])assert.equal(analysis.records.find(r=>r.key===key).value,node.review.values[key],key);
  if(kind==='scale'){assert.match(book.getWorksheet('规模计算表').getCell('J49').formula,/\*3\.5,""\)$/);assert.match(book.getWorksheet('规模计算表').getCell('I49').value,/3\.5倍/);assert(Math.abs(flowFormulaValue(book.getWorksheet('规模计算表'),'J49')-feedSelectionDemand({...d.values,...node.values},node.review.values).average)<1e-9);assert((await zip.file('xl/worksheets/sheet5.xml').async('nodebuffer')).equals(await (await JSZip.loadAsync(template(kind))).file('xl/worksheets/sheet5.xml').async('nodebuffer')));}
  const target=structuredClone(d);for(const key of ['feedAverageFactor','selectionApplication','selectionMedium','selectionSugarDuty','selectionValveSeat','density','housingRating'])target.processRoutes.nodes[0].review.values[key]='';const config={targetNodeId:node.id},preview=previewImport(analysis,target,config),rows=preview.rows.filter(r=>['feedAverageFactor','selectionApplication','selectionMedium','selectionSugarDuty','selectionValveSeat','density','housingRating'].includes(r.key));assert(rows.every(r=>r.valid));const applied=applyImport(analysis,target,config,rows.map(r=>r.id),false);assert.equal(applied.processRoutes.nodes[0].review.values.feedAverageFactor,'3.5');
 }
});
test('真实两表回读后重新执行选型冲突检查，不信任缓存审核结论',async()=>{
 const d=fixture(),node=d.processRoutes.nodes[0];Object.assign(node.review.values,{selectionMedium:'液糖',selectionSugarDuty:'是',selectionValveSeat:'EPDM',selectionDiscPolished:'是'});
 const proposal=await fillStepOneTemplate(template('proposal'),d,'proposal',{nodeId:node.id,originalSheetsOnly:true}),scale=await fillStepOneTemplate(template('scale'),d,'scale',{nodeId:node.id,originalSheetsOnly:true});
 const evidence=await readFlowSources(proposal.bytes,scale.bytes,'scale');evidence.projectEquipment.selectionReview={hardConflicts:[]};const result=auditEngineering(evidence);assert(result.hasFailures);assert(result.checks.some(c=>c.id==='selection-sugar-seat'&&c.status==='fail'));assert.equal(result.selectionReview.engineeringApproved,false);
});

test('既有原生文件读取正确识别选型条件文本与数值，不将勾选值当数字',async()=>{const d=fixture();Object.assign(d.processRoutes.nodes[0].review.values,{selectionApplication:'工业物料',selectionMedium:'其他',selectionMediumNote:'Synthetic process',feedAverageFactor:'3.5',housingRating:'40'});const bytes=await exportStepOneFile(d,'scale'),analysis=await analyzeStepOneFile(bytes,'scale');for(const key of ['selectionApplication','selectionMedium','selectionMediumNote','feedAverageFactor','housingRating']){const row=analysis.records.find(r=>r.key===key);assert(row?.valid,key);assert.equal(row.value,d.processRoutes.nodes[0].review.values[key]);}});

test('真实长管路输入回读使用完整项目明细，不将AI摘要截断当格式冲突',async()=>{const d=fixture(),node=d.processRoutes.nodes[0],pipe={version:1,pipes:[{id:'P001',link:'membrane-in',size:'DN125',pressure:'PN40',material:'316L',length:'12.5',flanges:'8',clamps:'0',source:'Synthetic explicit production duty rev1',owner:'我方',productionClass:'L',productionFlow:'133.2',cipClass:'P',cipFlow:''}],interfaces:[]};node.review.values.pipeDetails=JSON.stringify(pipe);const p=await fillStepOneTemplate(template('proposal'),d,'proposal',{nodeId:node.id,originalSheetsOnly:true}),s=await fillStepOneTemplate(template('scale'),d,'scale',{nodeId:node.id,originalSheetsOnly:true}),e=await readFlowSources(p.bytes,s.bytes,'scale');e.facts.push({document:'scale',usable:true,key:'pipeDetails',value:JSON.stringify(pipe).slice(0,40)});const result=auditEngineering(e);assert(!result.checks.some(c=>c.id==='selection-pipe-input'));assert.equal(result.selectionReview.pipeCandidates[0].candidates[0].size,'DN125');});

test('逐阀降噪检查区分设备最高压力、PN、本阀选型压力及已选结构',()=>{
 const inspect=(model,noise='79.5',pressure='63')=>check(evaluate({F14:pressure},{bom39Model:model,selectionValveNoise:noise}),'high-pressure-valve');
 for(const model of ['PN63；两级降噪型','阀前后压差52bar；两级降噪型','本阀选型压力52bar；两级降噪型待确认','本阀选型压力52bar；非多级降噪型','本阀选型压力52bar；单级或多级降噪','本阀选型压力52bar；要求两级降噪'])assert.equal(inspect(model).status,'pending',model);
 assert.equal(inspect('本阀选型压力40bar；单级','82').status,'not-applicable');
 assert.equal(inspect('本阀选型压力4.1 MPa；已选两级降噪型','79.5').status,'pass');
 assert.equal(inspect('本阀选型压力41bar；多级降噪型','80').status,'conflict');
 assert.equal(inspect('本阀选型压力41bar；单级比例调节阀').status,'conflict');
 assert.equal(inspect('本阀选型压力41bar；两级降噪型','').status,'pending');
 assert.equal(inspect('本阀选型压力40bar；选型压力45bar；两级降噪型').status,'pending');
});
