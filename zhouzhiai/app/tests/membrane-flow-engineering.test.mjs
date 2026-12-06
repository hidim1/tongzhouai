import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import express from 'express';
const data=fs.mkdtempSync(os.tmpdir()+'/zhouzhi-engineering-test-');process.env.TONGZHOU_DATA_DIR=data;process.env.TONGZHOU_NO_AUTO_CONNECT='1';
const {readFlowSources}=await import('../server/membrane-flow-plan.mjs'),{auditEngineering}=await import('../server/membrane-flow-engineering.mjs'),{fillStepOneTemplate}=await import('../server/membrane-step-one-template.mjs'),{flowFormulaValue}=await import('../server/membrane-flow-formula.mjs'),{buildReferenceGraph,validateReferenceDecision}=await import('../server/membrane-flow-reference.mjs'),{createReferenceDxf,verifyReferenceReadback}=await import('../server/membrane-flow-reference-cad.mjs'),{installFlowDraft}=await import('../server/membrane-flow-routes.mjs'),{newProject}=await import('../server/store.mjs');
const draft=JSON.parse(fs.readFileSync(new URL('./fixtures/membrane-flow-synthetic.json',import.meta.url))),n=draft.processRoutes.nodes[0],inputKeys=[...Object.keys(draft.values),...Object.keys(n.values),...Object.keys(n.review.values)],inputs={};for(const k of ['proposal','scale'])inputs[k]=(await fillStepOneTemplate(fs.readFileSync(new URL('../server/templates/membrane-step-one/'+k+'.xlsx',import.meta.url)),draft,k,{originalSheetsOnly:true})).bytes;
const e=await readFlowSources(inputs.proposal,inputs.scale,'scale',inputKeys),decision=e=>({application:'industrial-material',mode:'batch-one-loop',cipPump:'shared-feed',tankRole:'cip',sourceIds:e.facts.filter(f=>f.document==='scale'&&f.usable).map(f=>f.id),ruleIds:['SCOPE','MODES','GUARD','CIPFILTER','BACKFLOW','TAGS','VERSIONS'],questions:[]});
const at=(a,id)=>a.checks.find(c=>c.id===id);
test('未知清洗工况保持null，不把生产额定流量、估算持液量或设计最高压力当实际值',()=>{
 const a=auditEngineering(e,{});assert.equal(a.hasFailures,false);assert.equal(at(a,'cip-turnover').value,null);assert.equal(at(a,'cip-cf').value,null);assert.equal(at(a,'booster-duty').value,null);assert.equal(at(a,'cip-estimate').value,.8);assert.equal(at(a,'cip-estimate').status,'reference');assert.equal(a.interlocks.find(i=>i.id==='IL-02').setting,null);assert(a.interlocks.every(i=>i.status==='pending'));const g=buildReferenceGraph(validateReferenceDecision(e,decision(e)),e);assert.equal(g.decision.budget.cipFlow,null);assert.equal(at(a,'selected-basis').value,'回收率');
});
test('清洗实际运行点算置换、浓缩和TMP；25m清洗扬程、质量不闭合及越限真实拦截',()=>{
 const a=auditEngineering(e,{cipFlow:'20',cipHoldUp:'1',cipWaterFlux:'10',cipFeedHead:'30',cipLoopHead:'30',cipTmp:'3',cipTmpLimit:'5'});assert.equal(at(a,'cip-turnover').value,20);assert.equal(at(a,'cip-cf').status,'pass');assert.equal(at(a,'cip-return').value,14.08);assert.equal(at(a,'cip-tmp').value,2);assert.equal(a.hasFailures,false);
 assert.equal(at(auditEngineering(e,{cipLoopHead:'25'}),'cip-loop-head').status,'fail');assert(auditEngineering(e,{cipFlow:'5',cipPermeateFlow:'5'}).hasFailures);assert(auditEngineering(e,{cipFlow:'20',cipHoldUp:'0'}).hasFailures);assert(auditEngineering(e,{cipTmp:'6',cipTmpLimit:'5'}).hasFailures);assert(auditEngineering(e,{cipFlow:'20',cipWaterFlux:'10',cipPermeateFlow:'10'}).hasFailures);
});
test('只取手册范围内曲线候选，电机额定功率不回填；区段40bar不能放行25bar泵',()=>{
 const a=auditEngineering(e,{}),option=a.candidates.find(p=>p.pumpIndex===0).options.find(c=>c.model==='CDMF65-3-2');assert(option);assert(Math.abs(option.headAtDuty-39.2)<1e-9);assert.equal(option.motorRatedKw,15);assert.equal(a.candidates[0].selectedModel,null);assert.equal(n.review.values.pump0Model,undefined);
 const x=structuredClone(e);for(const[key,value]of [['pump1Model','CDMF65-8-1'],['pump1Head','100']])x.facts.push({id:'manual-'+key,document:'scale',key,value,usable:true});assert.equal(at(auditEngineering(x,{boostCasingPressure:'40'}),'pump-1-pressure').status,'fail');assert.equal(at(auditEngineering(e,{npsha:'1',npshr:'1'}),'pump-npsh').status,'fail');
 const y=structuredClone(e);y.facts.find(f=>f.document==='scale'&&f.key==='pump0Flow').value='331';assert.deepEqual(auditEngineering(y,{}).candidates[0].options,[]);
});
test('实际口径数量核流速，不把准则24.4mm当默认；高压阈值不自动采用设计压力',()=>{
 const a=auditEngineering(e,{housingPermeateId:'24.4',housingPermeatePorts:'2',housingRating:'40'});assert.equal(at(a,'permeate-velocity').status,'pass');assert.equal(at(a,'housing-pressure').status,'pass');assert.equal(at(auditEngineering(e,{housingPermeateId:'24.4',housingPermeatePorts:'1'}),'permeate-velocity').status,'fail');assert(auditEngineering(e,{housingPermeatePorts:'1.5'}).hasFailures);assert(auditEngineering(e,{highPressureTrip:'40'}).hasFailures);assert.equal(at(auditEngineering(e,{}),'permeate-velocity').value,null);
});
test('原表明确4倍的漏乘被修正，联锁留在核对记录且单张CAD属性可回读',async()=>{
 const {default:ExcelJS}=await import('exceljs');const w=new ExcelJS.Workbook();await w.xlsx.load(inputs.scale);const s=w.getWorksheet('规模计算表');assert.equal(s.getCell('J49').formula,'IF(COUNT(J40,F36)=2,J40*F36/1000*4,"")');assert(Math.abs(flowFormulaValue(s,'J49')-71.04)<1e-8);
 e.engineeringAudit=auditEngineering(e,{});const g=buildReferenceGraph(validateReferenceDecision(e,decision(e)),e),cad=createReferenceDxf(g,e),r=verifyReferenceReadback(cad.bytes,cad.manifest);assert.equal(r.pages,1);assert(!cad.manifest.texts.some(t=>/IL-04|清洗实际供液流量|CDMF65-3-2|指纹|规则包|核对记录/.test(t.text)));assert(g.engineeringAudit.interlocks.some(i=>i.id==='IL-04'));assert(JSON.stringify(g.engineeringAudit.candidates).includes('CDMF65-3-2'));assert(g.nodes.find(n=>n.id==='cipLevel'));assert.equal(g.nodes.find(n=>n.id==='memInPI').type,'PIT');
});
test('12只膜壳布局保持原图块尺寸且无堆叠，全部管线和文字可回读',()=>{
 const g=buildReferenceGraph({...validateReferenceDecision(e,decision(e)),budget:{...validateReferenceDecision(e,decision(e)).budget,shells:12,elements:48}},e),shells=g.nodes.filter(n=>n.kind==='membrane').sort((a,b)=>a.y-b.y);assert.equal(shells.length,12);for(let i=1;i<shells.length;i++)assert(shells[i].y-shells[i-1].y>=26);assert(shells.at(-1).y<465);const cad=createReferenceDxf(g,e);assert.equal(verifyReferenceReadback(cad.bytes,cad.manifest).passed,true);
});
test('已知失败在AI/CAD前拦截，核对报告可下载且跨项目隔离，同输入不重复执行',async t=>{
 const p=newProject('工程失败合成测试'),other=newProject('另一项目'),db={jobs:[]};let ai=0,cad=0;const app=express();app.use(express.json());installFlowDraft(app,{db,save:()=>{},idle:()=>{},askAI:async()=>{ai++;throw Error('已知失败不应启动AI');},cancelAI:async()=>{},convert:async()=>{cad++;throw Error('不应启动CAD');}});app.use((e,q,r,_n)=>r.status(e.status||400).json({error:e.message}));const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));t.after(()=>{server.closeAllConnections();server.close();});const base='http://127.0.0.1:'+server.address().port+'/api/preview/projects/'+p.id+'/flow-drafts';
 const upload=async()=>{const form=new FormData();for(const k of ['proposal','scale'])form.append(k,new Blob([inputs[k]]),k+'.xlsx');form.append('engineeringInputs',JSON.stringify({cipLoopHead:'25'}));return(await fetch(base,{method:'POST',body:form})).json();};const first=await upload();let record;for(let i=0;i<100;i++){record=await(await fetch(base+'/'+first.id)).json();if(record.status!=='running')break;await new Promise(r=>setTimeout(r,10));}assert.equal(record.status,'needs-input');assert.equal(ai,0);assert.equal(cad,0);assert.equal((await upload()).id,first.id);assert.equal((await fetch(base+'/'+first.id+'/files/engineering-audit.json')).status,200);assert.equal((await fetch(base+'/'+first.id+'/files/drawing.dwg')).status,404);assert.equal((await fetch(base.replace(p.id,other.id)+'/'+first.id+'/files/engineering-audit.json')).status,404);
});
test.after(()=>fs.rmSync(data,{recursive:true,force:true}));

 test('高压批次不将中低压平均通量倍率分支误报为缺资料',()=>{const high=structuredClone(e),pressure=high.facts.find(f=>f.document===high.primary&&f.key==='F14');assert(pressure);pressure.value='63';const a=auditEngineering(high,{});assert.equal(at(a,'feed-average4').status,'not-applicable');assert.equal(at(a,'feed-average4').value,null);assert(at(a,'feed-initial2'));});

test('清洗通道明确不能过流时区分资料齐备与设计冲突', () => {
 const conditions={basis:'软件验证工况 rev1',cipFlow:'40',cipHoldUp:'2',cipPermeateFlow:'20',cipFeedHead:'30',cipLoopHead:'30',cipTmp:'1',cipTmpLimit:'2'};
 const blocked=auditEngineering(e,{...conditions,stoppedBoosterPassage:'已确认不可以'});
 assert.equal(at(blocked,'cip-conditions').status,'reference');
 const passage=at(blocked,'cip-pass');
 assert.equal(passage.status,'fail');
 assert.equal(passage.value,'已确认不可以');
 assert.match(passage.reason,/无法贯通/);
 const unknown=auditEngineering(e,conditions);
 assert.equal(at(unknown,'cip-pass').status,'pending');
 assert.equal(at(unknown,'cip-pass').value,null);
 const open=auditEngineering(e,{...conditions,stoppedBoosterPassage:'已确认可以'});
 assert.equal(at(open,'cip-pass').status,'pending');
 assert.match(at(open,'cip-pass').reason,/阻力依据/);
});
