import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import express from 'express';

process.env.TONGZHOU_DATA_DIR=await mkdtemp(path.join(os.tmpdir(),'membrane-run-'));
const {installMembraneRun}=await import('../server/membrane-run.mjs');
const {newProject,projectDir}=await import('../server/store.mjs');
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function setup(t,options={}){
 const p=newProject('全流程隔离测试'),db={jobs:[],versions:[]},calls=[];
 const node={type:'卷式纳滤',id:'node-1',values:{C10:'100'},review:{values:{}}};
 p.stepOne={revision:1,draft:{values:{F5:'1'},processRoutes:{nodes:[node]}}};
 function job(type,extra){const j={id:type+db.jobs.length,type,status:'completed',projectId:p.id,...extra};db.jobs.push(j);calls.push(type);return j;}
 const app=express();app.use(express.json());
 const install=()=>installMembraneRun(app,{db,save(){},idle(){},confirmStep(){return{revision:p.stepOne.revision};},
  exportSheet(id,{kind}){return{id:kind};},draw(){return job('flow-draft');},audit(){return job('bom-audit');},
  compileBid(){return job('scheme-documents');},exportScheme(){calls.push('export');return{id:'word'};},
  backfill(id,body){return job('source-backfill',body.viewId?{}:{status:'needs-view',views:[{id:'view-1'},{id:'view-2'}]});},
  applyBackfill(){return{revision:p.stepOne.revision,issues:[{key:'C10',reason:'建议书或图纸存在不同明确值',sources:[{value:100},{value:120}]}]};},...options});
 install();app.use((e,req,res,next)=>res.status(e.status||400).json({error:e.message}));
 const listener=app.listen(0,'127.0.0.1');await new Promise(done=>listener.once('listening',done));t.after(()=>{listener.closeAllConnections();listener.close();});
 const url='http://127.0.0.1:'+listener.address().port+'/api/preview/projects/'+p.id+'/membrane-run';
 const send=async(body,sub='')=>{const res=await fetch(url+sub,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({nodeId:node.id,expectedRevision:p.stepOne.revision,brief:'',...body})});return[res.status,await res.json()];};
 async function wait(status){for(let i=0;i<90;i++){const r=await(await fetch(url)).json();if(r?.status===status)return r;await sleep(75);}assert.fail('未到达 '+status+'，当前 '+JSON.stringify(db.membraneRuns[p.id]));}
 return{p,node,db,calls,send,wait};
}
test('确认设计依据才绘图，只有本次清单回写后才编制，重复请求不并发',async t=>{
 const {p,node,db,calls,send,wait}=await setup(t);
 Object.assign(node.values,{C12:'75',concentrationFactor:'5'});
 const [,start]=await send({});const gated=await wait('input');
 assert.match(gated.message,/设计依据/);assert.deepEqual(calls,[]);
 node.review.values.designBasis='回收率';p.stepOne.revision++;
 assert.equal((await send({runId:start.id,expectedRevision:1}))[0],409);
 const [,run]=await send({runId:start.id});assert.equal((await send({runId:run.id}))[1].id,run.id);
 const list=await wait('checklist');assert.deepEqual(calls,['flow-draft','bom-audit']);
 const v={projectId:p.id,id:'accepted-version',rows:[{}],mode:'live',status:'draft',revision:3,bomAudit:{auditId:'older-audit',viewId:'view-1',quantityAcceptance:{at:'now',revision:3},costWriteback:{revision:3,documentId:'step-export-test'}}};
 db.versions.push(v);await sleep(2600);assert(!calls.includes('scheme-documents'));
 v.bomAudit.auditId=list.auditId;await wait('completed');assert.deepEqual(calls,['flow-draft','bom-audit','scheme-documents','export']);
});
test('上传图纸，多视图和来源冲突分别等待确认，终止后不能自动采用',async t=>{
 const {p,db,calls,send,wait}=await setup(t);
 p.stepOneFiles={uploads:[{id:'proposal',kind:'proposal'}],exports:[]};
 const dir=path.join(projectDir(p.id),'step-one/process-drawings');await mkdir(dir,{recursive:true});await writeFile(path.join(dir,'index.json'),JSON.stringify([{id:'drawing',name:'工艺图.dxf',extension:'.dxf'}]));
 await send({});const first=await wait('view');assert.equal((await send({runId:first.id,viewId:'unknown'}))[0],400);
 await send({runId:first.id,viewId:'view-2'});const mismatch=await wait('conflict');assert.match(mismatch.issues[0],/100.*120/);
 assert.equal((await send({runId:first.id}))[0],400);await send({runId:first.id,acknowledge:true});
 await wait('checklist');assert(!calls.includes('flow-draft'));assert.equal((await send({runId:first.id},'/stop'))[1].status,'stopped');assert.equal(db.versions.length,0);
});

test('要求单独变更只重编；清单版本变化不得复用旧稿',async t=>{
 const {db,p,node,send,wait,calls}=await setup(t,{tenderCurrent:()=>true,tenderKey:()=>'file-v1'});
 const [,run]=await send({brief:'甲'}),audit=await wait('checklist');
 const v={id:'v',projectId:p.id,revision:1,mode:'live',status:'draft',rows:[{}],bomAudit:{auditId:audit.auditId,quantityAcceptance:{at:'now',revision:1},costWriteback:{documentId:'w',revision:1}}};db.versions.push(v);
 await wait('completed');await send({runId:run.id,brief:'乙'});await wait('completed');assert.equal(calls.filter(x=>x==='scheme-documents').length,2);assert.equal(calls.filter(x=>x==='flow-draft').length,1);
 const [,reuse]=await send({runId:run.id,brief:'乙'});assert.equal(reuse.status,'completed');
 v.revision++;const [,pending]=await send({runId:run.id,brief:'乙'});assert.equal(pending.status,'checklist');assert.equal(pending.outputId,null);
});
