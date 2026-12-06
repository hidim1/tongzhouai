import test from 'node:test';import assert from 'node:assert/strict';
import {deriveCaseWorkflow,caseLinkedKeys,casePipePlan,refreshCasePipes} from '../shared/membrane-case-workflow.mjs';
const v={C8:'批次式',C10:'150',C11:'10',C12:'70',C15:'0',concentrationFactor:'4',F7:'25',F11:'37',F10:'DS99K-8040CT-V3',F14:'16',C24:'不需要',F23:'316L',F24:'316L',F25:'316L',processRequirement:'工业物料；一组内循环；进料泵兼清洗；1台进料泵、1台增压泵，不另配第二台增压泵'};
const r={designBasis:'回收率',selectionApplication:'工业物料',selectionHighSolids:'否',twofoldFlux:'30',feedAverageFactor:'4',cipSizingMethod:'中大型卷式膜准则估算',density:'1000',pump0Head:'35',casePumpPressure:'10',casePumpPressureSource:'软件演示输入',casePipeSeries:'英制卫生管',casePipePressure:'PN16'};
test('case links strict housing ceiling, case flow and actual duty head; maintains independent recovery',()=>{const p=deriveCaseWorkflow(v,r);assert.equal(p.proposals.shells,'3');assert.equal(p.proposals.cores,'4');assert.equal(p.proposals.pump0Flow,'44.4');assert.equal(p.proposals.pump3Flow,'48');assert.equal(p.proposals.pump3Head,'25');assert.equal(p.proposals.pump1Head,'42');assert.equal(p.caseDesign.selectedElements,12);assert.equal(p.caseDesign.selectedArea,444);assert.equal(v.concentrationFactor,'4');assert.equal(p.engineeringApproved,false);});
test('linked calculations recompute, missing prerequisites clear, manual overrides retained',()=>{const first=deriveCaseWorkflow(v,r);const next=deriveCaseWorkflow({...v,C10:'300'},first.values,caseLinkedKeys);assert.equal(next.proposals.shells,'6');assert.equal(next.proposals.pump3Flow,'96');const manual=deriveCaseWorkflow(v,{...first.values,pump0Flow:'60'},caseLinkedKeys.filter(k=>k!=='pump0Flow'));assert.equal(manual.values.pump0Flow,'60');assert.equal(manual.values.pump1Flow,'60');assert.equal(deriveCaseWorkflow(v,{...r,twofoldFlux:''}).proposals.pump0Flow,undefined);assert.equal(deriveCaseWorkflow(v,{...r,casePumpPressureSource:''}).proposals.pump1Head,undefined);});
test('actual cleaning demand supersedes estimate; continuous and unknown solids not guessed',()=>{assert.equal(deriveCaseWorkflow(v,{...r,cipFlow:'100'}).proposals.pump0Flow,'100');assert.equal(deriveCaseWorkflow({...v,C8:'连续式'},r).proposals.loopGroups,undefined);assert.equal(deriveCaseWorkflow(v,{...r,selectionHighSolids:''}).proposals.cores,undefined);assert.ok(deriveCaseWorkflow(v,{...r,casePumpPressure:'20'}).conflicts.some(x=>x.includes('超过')));});
test('exact series PN and inner diameter sizing, no invented measurements, retained manual rows and interface',()=>{const state=deriveCaseWorkflow(v,r).values,p=casePipePlan(v,state);assert.equal(p.changes.length,8);assert.ok(p.pipes.pipes.every(x=>x.size.endsWith('"')&&x.pressure==='PN16'&&x.length===''&&x.flanges===''&&x.clamps===''&&x.cipFlow===''));const next=refreshCasePipes(v,{...state,pipeDetails:JSON.stringify(p.pipes),pump0Flow:'80'},p.pipes.pipes);assert.equal(next.pipes.pipes.length,8);assert.equal(next.pipes.pipes.find(x=>x.link==='feed-pump').productionFlow,'80');const manual=structuredClone(p.pipes);manual.pipes[0].length='12.5';manual.interfaces=[{id:'IF01',endpoint:'product-out',equipment:'客户罐',owner:'客户',source:'测试客户明确输入'}];const again=refreshCasePipes(v,{...state,pipeDetails:JSON.stringify(manual),pump0Flow:'80'},p.pipes.pipes);assert.equal(again.pipes.pipes[0].length,'12.5');assert.equal(again.pipes.pipes[0].productionFlow,'44.4');assert.equal(again.pipes.interfaces[0].equipment,'客户罐');assert.equal(new Set(again.pipes.pipes.map(p=>p.id)).size,8);assert.equal(casePipePlan({...v,F14:'40'},state).changes.length,0);});
import {prepareStepOneDownload} from '../src/step-one-download.mjs';
import {pumpCandidates} from '../server/membrane-pump-evidence.mjs';
test('download verifies authenticated Excel before using stable same-origin attachment link',async()=>{const url='/api/preview/projects/project-test/step-one/documents/step-export-1234abcd/download';const bytes=new Uint8Array([80,75,3,4,5]);const file=await prepareStepOneDownload(url,'规模计算表.xlsx',5,{fetch:async()=>new Response(bytes,{headers:{'content-type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','content-length':'5'}})});assert.equal(file.url,url);await assert.rejects(()=>prepareStepOneDownload(url,'x.xlsx',5,{fetch:async()=>new Response('{"error":"login"}',{headers:{'content-type':'application/json'}})}),/不是 Excel/);await assert.rejects(()=>prepareStepOneDownload(url,'x.xlsx',100,{fetch:async()=>new Response(bytes,{headers:{'content-type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}})}),/不完整/);});
test('pump selection uses only catalog interpolation without inventing actual approval',()=>{const result=pumpCandidates(44.4,42,{requiredPressure:16,connection:'法兰'});assert.ok(result.length);for(const c of result){assert.ok(c.headAtDuty>=42);assert.ok(c.rating===null||c.rating>=16);assert.ok(c.sourceSha256&&c.sourcePage);assert.match(c.status,/未确认/);}assert.deepEqual(pumpCandidates(1e8,42),[]);});

test('single-loop calculations require affirmative current project text and consistent grouping',()=>{
 for(const text of ['原方案采用一组内循环','是否采用一组内循环？','11组内循环','一组内循环或两组内循环','一组内循环；另有两组内循环','若水质允许，采用一组内循环']){
  assert.equal(deriveCaseWorkflow({...v,processRequirement:text},r).proposals.groupsA,undefined,text);
 }
 assert.equal(deriveCaseWorkflow(v,{...r,loopGroups:'2'}).proposals.groupsA,undefined);
 assert.equal(deriveCaseWorkflow({...v,processRequirement:'本项目采用单组内循环'},r).proposals.groupsA,'1');
});

const noLoopValues={...v,C9:'停机 CIP',F14:'25',processRequirement:'批次、停机清洗，无内循环'};
const noLoopReview={...r,sel_operationProfile:'批次停机清洗无内循环',casePumpPressure:'15',pump0Count:'1',pump1Count:'1',pump2Count:'0',groupsA:'0',groupsB:'0',loopGroups:'0'};
test('无内循环仅扣进料扬程，切换模式不沿用循环泵扬程，不填虚拟泵',async()=>{
 const {resolveCaseReview}=await import('../shared/membrane-case-workflow.mjs');
 const calc=review=>deriveCaseWorkflow(noLoopValues,{...noLoopReview,...review});
 for(const edit of [{},{pump3Head:'25'},{pump3Count:'0',pump4Head:'30'}]){
  const x=calc(edit);
  assert.equal(x.requiredBoostHead,118);assert.equal(x.proposals.pump1Head,'118');
  assert.match(x.sources.pump1Head,/无内循环/);assert.equal(x.proposals.pump3Head,undefined);
  assert(!x.pending.some(t=>t.includes('循环分组未明确')));
 }
 const old={values:{...noLoopReview,pump1Head:'93',pump3Head:'25'},caseLinks:['pump1Head','pump3Head']};
 const current=resolveCaseReview(noLoopValues,old);
 assert.equal(current.values.pump1Head,'118');assert.equal(current.values.pump3Head,undefined);
 assert.equal(resolveCaseReview(noLoopValues,{...old,caseLinks:['pump3Head']}).values.pump1Head,'93');
 assert.equal(resolveCaseReview(noLoopValues,{...old,values:{...old.values,density:''}}).values.pump1Head,undefined);
 const loop=deriveCaseWorkflow({...v,F14:'25',C9:'停机 CIP'},{...r,casePumpPressure:'15',sel_operationProfile:'批次停机清洗有内循环'});
 assert.equal(loop.proposals.pump1Head,'93');
});
test('无循环缺工况、超压和配置冲突停止分配，多泵只核总扬程',()=>{
 const calc=(review={},values={})=>deriveCaseWorkflow({...noLoopValues,...values},{...noLoopReview,...review});
 for(const edit of [{casePumpPressure:''},{casePumpPressureSource:''},{density:''},{pump0Head:''},{pump0Head:'-2'},{pump0Count:'0'}]){
  assert.equal(calc(edit).requiredBoostHead,null);
 }
 for(const edit of [{casePumpPressure:'26'},{casePumpPressure:'2'},{groupsA:'1'},{shellsB:'2'},{pump3Count:'1'},{pump4Count:'1'}]){
  const x=calc(edit);assert(x.conflicts.length);assert.equal(x.proposals.pump1Head,undefined);
 }
 assert.equal(calc({},{processRequirement:'本项目采用单组内循环'}).requiredBoostHead,null);
 assert.equal(calc({},{C8:'连续式'}).requiredBoostHead,null);
 assert.equal(calc({},{C9:'不停机 CIP'}).requiredBoostHead,null);
 for(const edit of [{pump1Count:'0'},{pump1Count:'2'},{pump2Count:'1'},{pump2Count:''}]){
  const x=calc(edit);assert.equal(x.requiredBoostHead,118);assert.equal(x.proposals.pump1Head,undefined);
 }
 assert.equal(calc({pump1Head:'131'}).values.pump1Head,'131');
});
