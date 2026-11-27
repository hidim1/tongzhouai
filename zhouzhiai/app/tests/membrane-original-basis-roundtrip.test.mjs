import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import JSZip from 'jszip';
import {fillStepOneTemplate} from '../server/membrane-step-one-template.mjs';
import {analyzeStepOneFile,previewImport,applyImport,STEP_ONE_ANALYSIS_REVISION} from '../server/membrane-step-one-files.mjs';
const node=()=>({id:'route-13131313-1313-4131-8131-131313131313',type:'卷式纳滤',values:{deviceCount:'1',C10:'180.5',C11:'7.5',C12:'67.5',concentrationFactor:'3.5',C15:'12.5',F7:'22.5',F11:'37.2'},review:{values:{designBasis:'浓缩倍率',cores:'4',shells:'6'}}});
const draft=n=>({values:{F5:'1'},processRoutes:{nodes:[n]}});
test('原2/5张表模式往返保留两个独立输入及设计依据，指定节点导入不改另一节点',async()=>{
 for(const kind of ['proposal','scale']){
  const n=node(),bytes=(await fillStepOneTemplate(await fs.readFile(new URL('../server/templates/membrane-step-one/'+kind+'.xlsx',import.meta.url)),draft(n),kind,{originalSheetsOnly:true})).bytes,analysis=await analyzeStepOneFile(bytes,kind);
  assert.equal(analysis.analysisRevision,STEP_ONE_ANALYSIS_REVISION);
  const values=Object.fromEntries(analysis.records.filter(r=>['C12','concentrationFactor','designBasis'].includes(r.key)).map(r=>[r.key,r.value]));assert.deepEqual(values,{C12:'67.5',concentrationFactor:'3.5',designBasis:'浓缩倍率'});
  const first=node(),second=node();second.id='route-14141414-1414-4141-8141-141414141414';second.values={...second.values,C12:'20',concentrationFactor:'2'};second.review.values.designBasis='回收率';const target={values:{F5:'2'},processRoutes:{nodes:[first,second]}},before=structuredClone(first),preview=previewImport(analysis,target,{targetNodeId:second.id}),ids=preview.rows.filter(r=>['C12','concentrationFactor','designBasis'].includes(r.key)).map(r=>r.id);assert.equal(ids.length,3);
  const imported=applyImport(analysis,target,{targetNodeId:second.id},ids,false);assert.deepEqual(imported.processRoutes.nodes[0].values,before.values);assert.equal(imported.processRoutes.nodes[0].review.values.designBasis,before.review.values.designBasis);assert.equal(imported.processRoutes.nodes[1].values.C12,'67.5');assert.equal(imported.processRoutes.nodes[1].values.concentrationFactor,'3.5');assert.equal(imported.processRoutes.nodes[1].review.values.designBasis,'浓缩倍率');
 }
});
test('表内输入修改后不恢复旧包声明，缺失的独立输入也不由另一条链推算',async()=>{
 const template=await fs.readFile(new URL('../server/templates/membrane-step-one/scale.xlsx',import.meta.url)),n=node(),bytes=(await fillStepOneTemplate(template,draft(n),'scale',{originalSheetsOnly:true})).bytes,z=await JSZip.loadAsync(bytes),sheet=z.file('xl/worksheets/sheet1.xml');let changed=false;const xml=(await sheet.async('string')).replace(/(<c\b[^>]*\br="C41"[^>]*>)([\s\S]*?)(<\/c>)/,(_,a,b,c)=>{assert.match(b,/<v>67\.5<\/v>/);changed=true;return a+b.replace('<v>67.5</v>','<v>80</v>')+c;});assert(changed);z.file('xl/worksheets/sheet1.xml',xml);
 const analysis=await analyzeStepOneFile(await z.generateAsync({type:'nodebuffer'}),'scale');assert.equal(analysis.records.find(r=>r.key==='C12').value,'80');assert(!analysis.records.some(r=>r.key==='concentrationFactor'||r.key==='designBasis'));assert(analysis.warnings.some(w=>w.includes('旧设备明细')));
 const missing=node();missing.values.C12='';const proposal=(await fillStepOneTemplate(await fs.readFile(new URL('../server/templates/membrane-step-one/proposal.xlsx',import.meta.url)),draft(missing),'proposal',{originalSheetsOnly:true})).bytes,a=await analyzeStepOneFile(proposal,'proposal');assert(!a.records.some(r=>r.key==='C12'));assert.equal(a.records.find(r=>r.key==='concentrationFactor').value,'3.5');
});
