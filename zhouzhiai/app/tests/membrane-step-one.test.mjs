import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import express from 'express';import {randomUUID} from 'node:crypto';
import {catalog} from '../shared/membrane-step-one-catalog.mjs';
import {normalizeStepOne,stepOneIssues,engineeringKey,pressureResults,describeStepOne,moduleFields,moduleTypes} from '../shared/membrane-step-one.mjs';
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'zhouzhi-step-one-test-'));process.env.TONGZHOU_DATA_DIR=dir;
const {store,newProject}=await import('../server/store.mjs');
const {installStepOne,requireCurrentStepOne}=await import('../server/membrane-step-one-routes.mjs');
const {directionContext}=await import('../server/preview-workflow.mjs');
export function fixture(type='卷式纳滤'){
 const values={};for(const f of catalog.schema.fields){if(f.auto)continue;if(f.checklist)values[f.cell]='';else values[f.cell]=f.options?f.options[0]:f.type==='number'?String(Math.max(f.min??1,1)):f.type==='date'?'2026-11-15':'合成测试';}values.F5='1';
 const nv={};for(const f of moduleFields(type))nv[f.cell]=f.options?f.options[0]:f.type==='number'?String(Math.max(f.min??1,1)):'合成模块';
 if(type==='卷式纳滤'){Object.assign(nv,{deviceCount:'1',C10:'100',C11:'5',C12:'80',C15:'10',concentrationFactor:'4',F7:'20',F11:'37'});}
 return normalizeStepOne({values,notes:{},processRoutes:{nodes:[{id:'route-'+randomUUID(),type,values:nv}]}});
}
test('独立公式、原顺序和重复模块保留；禁止伪造计算结果进入后续',()=>{
 const d=fixture(),node=d.processRoutes.nodes[0],calc=pressureResults(node.values);assert.equal(stepOneIssues(d).length,0);assert.deepEqual(calc,{C16:80,C13:20,F15:800,F16:800/37,C14:.5,factorConcentrate:25,factorFiltrate:85,factorArea:850,factorCount:850/37,factorWaterRatio:.4});
 d.values.F5='2';d.processRoutes.nodes.push({...structuredClone(node),id:'route-'+randomUUID(),values:{...node.values,C12:'60'}});d.processRoutes.nodes[0].values.F15='999999';
 const clean=normalizeStepOne(d),summary=describeStepOne(clean);assert(!('F15'in clean.processRoutes.nodes[0].values));assert.equal(summary.orderedModules.length,2);assert.equal(summary.orderedModules[1].calculated.C16,60);assert.equal(summary.orderedModules[0].calculated.C16,80);
 const before=engineeringKey(clean);clean.tab='delivery';clean.processRoutes.nodes[0].review.open=true;clean.notes.emptyNote='';assert.equal(engineeringKey(clean),before);clean.processRoutes.nodes.reverse();assert.notEqual(engineeringKey(clean),before);
});
test('所有13类模块可保存；漏填、范围和其他备注严格拦截；陶瓷设计核对不声称已完成',()=>{
 for(const type of moduleTypes){const d=fixture(type);assert.equal(d.processRoutes.nodes[0].type,type);assert.equal(describeStepOne(d).orderedModules[0].type,type);if(!['中空超滤','卷式纳滤','卷式反渗透'].includes(type))assert.equal(describeStepOne(d).orderedModules[0].designReview,'待完善，未开展设计核对');}
 const d=fixture();d.values.B2='';d.processRoutes.nodes[0].values.C8='其他';d.processRoutes.nodes[0].values.C12='101';const issues=stepOneIssues(d);assert(issues.some(i=>i.key==='B2'));assert(issues.some(i=>i.key===d.processRoutes.nodes[0].id+'-C8-note'));assert(issues.some(i=>i.key.endsWith('-C12')));
 assert.throws(()=>normalizeStepOne(JSON.parse('{"notes":{"__proto__":"bad"}}')),/字段无效/);
 const n=fixture().processRoutes.nodes[0];assert.throws(()=>normalizeStepOne({processRoutes:{nodes:[n,n]}}),/重复/);
});
test('项目API草稿持久化、双电脑冲突、确认去重和步骤二版本约束',{timeout:10000},async t=>{
 const app=express();app.use(express.json());installStepOne(app,{idle:id=>{if(store.jobs.some(j=>j.projectId===id&&j.status==='running'))throw Object.assign(Error('任务正在执行'),{status:409});}});app.use((e,req,res,next)=>res.status(e.status||400).json({error:e.message}));
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));t.after(()=>{server.closeAllConnections();server.close();fs.rmSync(dir,{recursive:true,force:true});});
 const p=newProject('合成步骤一'),other=newProject('独立项目'),prefix=`http://127.0.0.1:${server.address().port}/api/preview/projects/`;
 const request=async(id,method='GET',body,confirm=false)=>{const r=await fetch(prefix+id+'/step-one'+(confirm?'/confirm':''),{method,headers:{'Content-Type':'application/json'},body:body&&JSON.stringify(body)});return {status:r.status,data:await r.json()};};
 assert.equal((await request(p.id)).data.revision,0);const d=fixture();const saved=await request(p.id,'PUT',{expectedRevision:0,draft:d});assert.equal(saved.status,200);assert.equal(saved.data.revision,1);
 assert.equal((await request(other.id)).data.revision,0);assert.equal((await request('unknown')).status,404);assert.equal((await request(p.id,'PUT',{expectedRevision:0,draft:d})).status,409);
 const noChange=await request(p.id,'PUT',{expectedRevision:1,draft:d});assert.equal(noChange.data.revision,1);assert.equal(p.stepOne.revision,1);
 const invalid=structuredClone(d);invalid.values.B2='';assert.equal((await request(p.id,'POST',{expectedRevision:1,draft:invalid},true)).status,400);assert.equal(p.directions,undefined);
 const confirmed=await request(p.id,'POST',{expectedRevision:1,draft:d},true);assert.equal(confirmed.status,200);assert(confirmed.data.confirmed);assert.equal(p.directions.length,1);const old=structuredClone(confirmed.data.direction);assert.equal(old.targetCost,null);assert.match(directionContext(old),/单套进料总量/);assert.match(directionContext(old),/100/);requireCurrentStepOne(p,old);
 const repeat=await request(p.id,'POST',{expectedRevision:2,draft:d},true);assert.equal(repeat.status,200);assert(repeat.data.idempotent);assert.equal(repeat.data.revision,2);assert.equal(repeat.data.confirmedAt,confirmed.data.confirmedAt);assert.equal(p.directions.length,1);
 d.processRoutes.nodes[0].values.C12='60';assert.equal((await request(p.id,'PUT',{expectedRevision:2,draft:d})).status,200);assert.throws(()=>requireCurrentStepOne(p,old),/重新确认/);assert.equal((await request(p.id)).data.confirmed,false);
 assert.equal((await request(p.id,'POST',{expectedRevision:3,draft:d},true)).status,200);assert.equal(p.directions.length,2);assert.equal(old.stepOne.orderedModules[0].calculated.C16,80);assert.equal(p.directions.at(-1).stepOne.orderedModules[0].calculated.C16,60);
 const persisted=JSON.parse(fs.readFileSync(path.join(dir,'workspace.json')));assert.equal(persisted.projects.find(x=>x.id===p.id).stepOne.revision,4);assert(!persisted.projects.find(x=>x.id===other.id).stepOne);
 store.jobs.push({projectId:p.id,status:'running'});assert.equal((await request(p.id,'PUT',{expectedRevision:4,draft:d})).status,409);assert.equal(p.stepOne.revision,4);
});
