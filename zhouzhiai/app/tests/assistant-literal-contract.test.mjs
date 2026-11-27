import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {createAssistant} from '../server/preview-assistant.mjs';import {makeDocument} from '../server/preview-document.mjs';import {verifyOfficeContent} from '../server/office-content.mjs';import {officePackage,readPart,tags} from '../server/office-package.mjs';import {taskContract} from '../server/assistant-task-contract.mjs';
const raw='# 原始检修记录\n\n压力0.35 MPa，流量12.50 m³/h。\n\n末尾校验731。',message='把上传文件原样转换成Word，文字一字不改，原件保留，不联网。';
const changed={answer:'故障草稿自称完成',files:[{title:'检修记录',format:'docx',body:raw.replace('0.35','9.99').replace('末尾校验731。',''),columns:[],rows:[],presentation:null,workbook:null}]};
const settle=async job=>{for(let i=0;i<1000&&['running','queued'].includes(job.status);i++)await new Promise(r=>setTimeout(r,2));assert.ok(!['running','queued'].includes(job.status));};
const visible=async file=>{const z=await officePackage(file.path),$=await readPart(z,'word/document.xml');return tags($,'t').text();};
function harness(t,review){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'zhouzhi-literal-contract-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));const source={id:'source',name:'原文.md',path:dir+'/source.md',text:raw};fs.writeFileSync(source.path,raw);const session={id:dir,interactionMode:'work',files:[source],messages:[]},db={sessions:[session],jobs:[]};let builds=0,analyses=0,audits=0;
 const api=createAssistant({db,save(){},fileContext:f=>f,imageInputs:()=>[],cancelAI:async()=>{},steerAI:async()=>false,askAI:async(_id,prompt,schema)=>{if(schema.properties.ready){audits++;return await (review?.(db.jobs.at(-1),prompt)||{ready:true,checks:[{id:'request',status:'passed',reason:'故障注入核对：即使误判通过也必须由服务端保全原文'}]});}analyses++;return structuredClone(changed);},artifact:async(title,format,body,_c,_r,_s,_p,_e,options)=>{builds++;const target=dir+'/'+options.artifactId+'.docx';await makeDocument(title,body,target,{omitTitle:!!options.omitTitle});const check=await verifyOfficeContent(target,{format,title,body,omitTitle:!!options.omitTitle});options.onContentVerified?.(check);return{id:options.artifactId,name:title+'.docx',path:target};}});
 return{api,session,db,source,dir,counts:()=>({builds,analyses,audits})};
}
test('错误改写与错误核对都不能绕过当前原文转换约束；原文数字、尾部和原件保持完整',async t=>{
 const h=harness(t);await h.api.submit(h.session.id,{message});const job=h.db.jobs[0];await settle(job);assert.equal(job.status,'completed');assert.equal(job.taskContract.textConversion,true);assert.deepEqual(h.counts(),{builds:1,analyses:0,audits:1});const text=await visible(job.files[0]);assert.match(text,/0.35 MPa/);assert.match(text,/末尾校验731/);assert.doesNotMatch(text,/9.99/);assert.equal(fs.readFileSync(h.source.path,'utf8'),raw);
});
test('继续旧失败任务时错误缓存不被重放，源绑定成果幂等复用，旧不正确输出保留但不交付',async t=>{
 let fail=true;const h=harness(t,()=>{if(fail)throw Error('合成连接中断');});await h.api.submit(h.session.id,{message});const job=h.db.jobs[0];await settle(job);assert.equal(job.status,'failed');const good=job.files[0],old={id:'old-unbound',name:'旧稿.docx',path:h.dir+'/old.docx'};await makeDocument('旧稿','压力9.99 MPa',old.path);job.files.push(old);job.checkpoint.result=structuredClone(changed);job.checkpoint.analysisDraft=structuredClone(changed);job.checkpoint.nextFileIndex=1;
 fail=false;h.api.continue(job.id);await settle(job);assert.equal(job.status,'completed',job.error);assert.equal(job.files.length,1);assert.equal(job.files[0].id,good.id);assert.equal(h.counts().builds,1);assert.equal(h.counts().analyses,0);assert.ok(job.checkpoint.intermediateOutputs.some(f=>f.id===old.id));assert.ok(fs.existsSync(old.path));assert.doesNotMatch(await visible(job.files[0]),/9.99/);assert.equal(h.session.messages.filter(m=>m.role==='assistant').length,1);
});
test('原请求中的实质修改不走原样捷径；转换成不会被换成误识别，明确附加编辑仍保留',()=>{
 for(const msg of [message,'把文件原封不动转换成Word和PDF','原样转换成PDF'])assert.equal(taskContract(msg,[],{attachments:[{id:'s',name:'原文.md'}]}).textConversion,true,msg);
 for(const msg of ['原样转换成Word，末尾添加说明','原样转换成Word，在第二段插入提示','原样转换成Word，把压力换成0.4MPa','原样转换成Word，再提炼重点','原样转换成Word，去掉最后一段'])assert.equal(taskContract(msg,[],{attachments:[{id:'s',name:'原文.md'}]}).textConversion,undefined,msg);
});
test('核对期间接受的新指导会恢复正常分析，旧原样版本不混入新要求成果',async t=>{
 let guided=false;const h=harness(t,(job)=>{if(!guided){guided=true;job.guidance=[{message:'把压力改成9.99 MPa，并去掉校验句。'}];}return{ready:true,checks:[{id:'request',status:'passed',reason:'按最新要求核对'}]};});await h.api.submit(h.session.id,{message});const job=h.db.jobs[0];await settle(job);assert.equal(job.status,'failed');assert.equal(job.errorCode,'TASK_AUDIT_CHANGED');const old=job.files[0];h.api.continue(job.id);await settle(job);assert.equal(job.status,'completed');assert.equal(h.counts().analyses,1);assert.equal(job.files.length,1);assert.notEqual(job.files[0].id,old.id);assert.match(await visible(job.files[0]),/9.99/);assert.ok(job.checkpoint.intermediateOutputs.some(f=>f.id===old.id));assert.equal(fs.readFileSync(h.source.path,'utf8'),raw);
});
test('对话模式即使明确要求原样文件，也不能触发转换或发表虚假文件',async t=>{
 const h=harness(t);h.session.interactionMode='chat';await h.api.submit(h.session.id,{message});const job=h.db.jobs[0];await settle(job);assert.equal(job.status,'completed');assert.equal(job.needsWorkMode,true);assert.deepEqual(job.files,[]);assert.equal(h.counts().builds,0);assert.equal(h.counts().analyses,0);assert.match(job.answer,/工作/);
});


test('无法完整转换的原件不退回重抄、不发布文件，失败阶段也不能显示制作成功',async t=>{
 const h=harness(t);fs.writeFileSync(h.source.path,'# 附图\n\n![原图](diagram.png)');await h.api.submit(h.session.id,{message});const job=h.db.jobs[0];await settle(job);assert.equal(job.status,'failed');assert.equal(job.errorCode,'TASK_LITERAL_CONVERSION_FAILED');assert.equal(job.files.length,0);assert.equal(h.counts().analyses,0);assert.equal(h.counts().builds,0);assert.equal(job.checkpoint.timings[0].status,'failed');assert.equal(h.session.messages.filter(m=>m.role==='assistant').length,0);assert.ok(fs.existsSync(h.source.path));
});
