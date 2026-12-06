import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ExcelJS from 'exceljs';
import {fillStepOneTemplate} from '../server/membrane-step-one-template.mjs';
import {analyzeStepOneFile,previewImport,applyImport} from '../server/membrane-step-one-files.mjs';
import {inactiveLoopSelection} from '../server/membrane-review-inputs.mjs';
const read=p=>fs.readFileSync(new URL(p,import.meta.url));
function fixture(){
 const d=JSON.parse(read('./fixtures/membrane-tank-purpose-export-project.json')).stepOne.draft,n=d.processRoutes.nodes[0];
 n.values.processRequirement='本项目不设循环泵';
 n.review.caseLinks=[];n.review.casePipes=[];n.review.casePipeAuto=false;
 Object.assign(n.review.values,{sel_operationProfile:'批次停机清洗无内循环',groupsA:'0',groupsB:'0',loopGroups:'0',shellsA:'0',shellsB:'0',pump3Model:'CDMF65-2-2',pump3Power:'7.5',pump3Brand:'测试输入',pump3Connection:'法兰',pump3CasingPressure:'25',pump4Model:'旧型号'});
 return d;
}
async function render(d,kind='scale'){
 return (await fillStepOneTemplate(read('../server/templates/membrane-step-one/'+kind+'.xlsx'),d,kind,{originalSheetsOnly:true})).bytes;
}
test('批次无循环必须同时核实两列零排列，备用、正台数、缺项或矛盾均不清理',()=>{
 const n=fixture().processRoutes.nodes[0],check=(delta={},values={},conflicts=[])=>inactiveLoopSelection({...n.values,...values},{savedReviewInputs:{values:{...n.review.values,...delta}},caseWorkflow:{conflicts}});
 assert.ok(check());assert.ok(check({pump3Standby:'0'}));
 for(const key of ['pump3Standby','pump4Standby','pump3Count','pump4Count','pipeLoopAParallel','pipeLoopBParallel','groupsA','groupsB','loopGroups','shellsA','shellsB'])assert.equal(check({[key]:'1'}),false,key);
 assert.equal(check({groupsB:''}),false);assert.equal(check({sel_operationProfile:''}),false);
 assert.equal(check({},{C8:'连续式'}),false);assert.equal(check({},{C9:'不停机 CIP'}),false);assert.equal(check({},{},['工况冲突']),false);
});
test('无循环规模表两行不展示旧选型，保持原五表、材质及数量公式，旧输入可手选恢复',async()=>{
 const d=fixture(),before=JSON.stringify(d),bytes=await render(d),w=new ExcelJS.Workbook();await w.xlsx.load(bytes);
 assert.equal(JSON.stringify(d),before);assert.equal(w.worksheets.length,5);
 const s=w.getWorksheet('规模计算表');
 for(const row of [57,58]){
  for(const col of 'JKLMP')assert.ok(!s.getCell(col+row).value,col+row);
  assert.match(s.getCell('N'+row).formula,/F\$?48/);assert.match(s.getCell('O'+row).formula,/[KM]\$?45/);
 }
 const a=await analyzeStepOneFile(bytes,'scale'),cfg={newType:'卷式纳滤'},p=previewImport(a,{},cfg);
 for(const key of ['pump3Model','pump3Power','pump3Connection','pump3CasingPressure','pump3Brand','pump4Model']){
  const r=p.rows.find(r=>r.key===key);assert.ok(r?.valid,key);assert.equal(r.selected,false,key);assert.equal(r.value,d.processRoutes.nodes[0].review.values[key]);
 }
 const ids=p.rows.filter(r=>r.selected).map(r=>r.id);
 assert.ok(!applyImport(a,{},cfg,ids,true).processRoutes.nodes[0].review.values.pump3Model);
 assert.equal(applyImport(a,{},cfg,[...ids,p.rows.find(r=>r.key==='pump3Model').id],true).processRoutes.nodes[0].review.values.pump3Model,'CDMF65-2-2');
 const prop=previewImport(await analyzeStepOneFile(await render(d,'proposal'),'proposal'),{},cfg);
 assert.ok(prop.rows.find(r=>r.key==='pump3Model')?.selected);
});
test('备用循环泵保留实际填写的型号功率和回读选择',async()=>{
 const d=fixture();d.processRoutes.nodes[0].review.values.pump3Standby='1';
 const bytes=await render(d),w=new ExcelJS.Workbook();await w.xlsx.load(bytes);
 const s=w.getWorksheet('规模计算表');assert.equal(s.getCell('J57').value,'CDMF65-2-2');assert.equal(Number(s.getCell('M57').value),7.5);
 const p=previewImport(await analyzeStepOneFile(bytes,'scale'),{},{newType:'卷式纳滤'});assert.ok(p.rows.find(r=>r.key==='pump3Model')?.selected);
});
