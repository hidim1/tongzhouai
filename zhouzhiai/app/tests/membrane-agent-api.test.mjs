import {fileURLToPath} from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';

const dir=fs.mkdtempSync(path.join(os.tmpdir(),'zhouzhi-membrane-agent-api-'));
process.env.TONGZHOU_DATA_DIR=dir;
process.env.ZHOUZHI_MEMBRANE_DATA=fileURLToPath(new URL('./fixtures/membrane/',import.meta.url));
const {installPreview}=await import('../server/preview-routes.mjs');
const {previewAI}=await import('../server/preview-ai.mjs');
const {newProject}=await import('../server/store.mjs');
const {costCategories}=await import('../server/preview-estimate.mjs');
const parameters={industry:'pharma',routes:['uf'],capacity:1,requirements:['gmp'],explosion_proof:false};
const candidate={analysis:'独立测试资料，非真实预算。',risks:['需工程复核'],options:['low','mid','high'].map(tier=>({tier,name:tier,description:'独立初步配置',configuration:['供货范围待确认'],requirementIds:['gmp'],missing:['介质待确认'],lines:costCategories.map(category=>({category,configuration:tier,referenceId:'ai-experience',referenceUnchanged:false,quantityLow:null,quantityHigh:null,quantityBasis:'',amountLow:10000,amountHigh:12000,basis:'AI经验区间，非供应商报价',assumptions:['仅设备初步配置'],supportingReferenceIds:[],fileIds:[]}))}))};

test('HTTP estimate uses native tools and resumed validation loop; authorization failure is persisted and visible',async t=>{
  const app=express();app.use(express.json());installPreview(app);app.use((e,req,res,next)=>res.status(400).json({error:e.message}));
  const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
  const base=`http://127.0.0.1:${server.address().port}/api`;
  const originals={connect:previewAI.connect,request:previewAI.request,interrupt:previewAI.interrupt,respond:previewAI.respond};
  const pending=new Map(),protocol=[],toolsUsed=[],failures=[];let turn=0,rpc=0;
  previewAI.connect=async()=>{previewAI.status.authenticated=true;};
  previewAI.interrupt=async()=>{};
  previewAI.respond=(id,result)=>{pending.get(id)?.(result);pending.delete(id);};
  const tool=(threadId,turnId,name,args)=>new Promise(resolve=>{
    const id=++rpc;pending.set(id,resolve);toolsUsed.push(name);
    previewAI.emit('approval',{id,method:'item/tool/call',params:{threadId,turnId,callId:'call-'+id,tool:name,arguments:args}});
  });
  previewAI.request=async(method,p)=>{
    protocol.push(method);
    if(method==='thread/start'||method==='thread/resume'){
      if(method==='thread/start')assert(p.dynamicTools.some(t=>t.name==='membrane_validate_result'));
      else assert.equal(p.threadId,'native-membrane');
      assert.equal(p.config.web_search,'disabled');return{thread:{id:'native-membrane'}};
    }
    assert.equal(method,'turn/start');const index=++turn,turnId='turn-'+index;
    setImmediate(async()=>{
      try{
        if(index===2){
          let page=0;
          do{const r=await tool(p.threadId,turnId,'membrane_read_task',{page});assert.equal(r.success,true);page=JSON.parse(r.contentItems[0].text).nextPage;}while(page!==null);
          await tool(p.threadId,turnId,'membrane_plan',{steps:[{title:'核对估算',criterion:'三档成本分别校验'}]});
          const invalid=structuredClone(candidate);invalid.options[0].lines[0].fileIds=['other-project-file'];
          const rejected=await tool(p.threadId,turnId,'membrane_validate_result',{candidate:invalid});
          assert.equal(JSON.parse(rejected.contentItems[0].text).valid,false);
          const passed=await tool(p.threadId,turnId,'membrane_validate_result',{candidate});
          assert.equal(JSON.parse(passed.contentItems[0].text).valid,true);
        }
        // First response deliberately skips all tools; it must NOT be delivered.
        previewAI.emit('event',{method:'item/completed',params:{threadId:p.threadId,turnId,item:{type:'agentMessage',phase:'final_answer',text:JSON.stringify({...candidate,sources:[]})}}});
        previewAI.emit('event',{method:'turn/completed',params:{threadId:p.threadId,turn:{id:turnId,status:'completed'}}});
      }catch(e){failures.push(e);previewAI.emit('disconnected',e);}
    });
    return{turn:{id:turnId}};
  };
  t.after(async()=>{previewAI.emit('disconnected',Error('test finished'));Object.assign(previewAI,originals);server.closeAllConnections();await new Promise(r=>server.close(r));fs.rmSync(dir,{recursive:true,force:true});});
  const project=newProject('Agent隔离测试项目');
  const submit=async()=>{
    const r=await fetch(base+`/preview/projects/${project.id}/estimate`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({parameters})});assert.equal(r.status,200);return r.json();
  };
  const wait=async id=>{
    for(let i=0;i<200;i++){
      const state=await(await fetch(base+'/preview/state')).json(),job=state.jobs.find(j=>j.id===id);
      if(job.status!=='running')return job;
      await new Promise(r=>setTimeout(r,10));
    }
    assert.fail('job never terminated');
  };
  const first=await submit(),done=await wait(first.id);
  assert.equal(failures.length,0,failures[0]?.stack);assert.equal(done.status,'completed',done.error);
  assert.equal(done.membraneAgent.rounds,2);assert.equal(project.estimates.length,1);
  assert.equal(protocol.filter(m=>m==='thread/start').length,1);assert.equal(protocol.filter(m=>m==='thread/resume').length,1);
  assert(toolsUsed.includes('membrane_plan'));assert(toolsUsed.includes('membrane_validate_result'));
  assert.doesNotMatch(JSON.stringify(done),/checkpoint|native-membrane|other-project-file|inputHash/);
  let attempts=0;previewAI.connect=async()=>{attempts++;throw Error('请在设置中保存 Mikoto API 密钥');};
  const second=await submit(),failed=await wait(second.id);
  assert.equal(failed.status,'failed');assert.equal(failed.errorCode,'MEMBRANE_AUTH_REQUIRED');assert.match(failed.error,/连接授权未配置/);
  assert.equal(attempts,1);assert.equal(project.estimates.length,1);
});
