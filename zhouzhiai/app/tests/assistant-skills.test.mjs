import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createSkillRuntime,skillReview,recordSkillOutcomes} from '../server/assistant-skills.mjs';
import {createAssistantTools} from '../server/assistant-tools.mjs';
import {createAssistant} from './helpers/assistant-artifact-storage.mjs';
import {publicPayload} from '../server/member-policy.mjs';
import {taskAuditSchemaFor,updateTaskPlan} from '../server/assistant-workflow.mjs';
import {matchesOutputSchema} from '../server/preview-result.mjs';
const base=path.resolve(import.meta.dirname,'../assistant-skills');
const job=(message,formats=[])=>({id:'skill-test',message,interactionMode:'work',status:'running',files:[],fileIds:[],deliveryFormats:formats,checkpoint:{}});
const runtime=(j,extra={})=>createSkillRuntime({job:j,capabilities:{artifacts:true,network:true,images:false},...extra});
const names=j=>j.checkpoint.skills.loaded.map(s=>s.name);
test('routes relevant skill bodies and keeps detailed resources out until needed',()=>{
 const j=job('制作一份Word工作通知',['docx']),r=runtime(j);r.prepare();
 assert.deepEqual(names(j),['zhouzhi-documents']);assert.deepEqual(Object.keys(j.checkpoint.skills.loaded[0].resources),['SKILL.md']);
 assert.ok(r.context().includes('zhouzhi_document_design'));assert.ok(!r.context().includes('流程读取原件时不存在的内容'));
 const index=r.access({action:'list'});assert.ok(index.items.some(s=>s.name==='zhouzhi-research'&&!s.loaded));
 const ref=r.access({action:'read',name:'zhouzhi-documents',resource:'references/editing.md'});assert.match(ref.content,/稳定块|正文样式/);
 assert.ok(j.checkpoint.skills.loaded[0].resources['references/editing.md']);
});
test('original edits load their format guide and preserve the original scope and permissions',()=>{
 const j=job('修改这份Word，保留原格式',['docx']);j.editOnly=true;j.taskContract={mode:'edit'};j.fileIds=['input'];
 const r=runtime(j,{files:[{id:'input',name:'原件.docx'}]});r.prepare();
 assert.deepEqual(names(j),['zhouzhi-documents','zhouzhi-source-review','zhouzhi-template-edit']);
 assert.ok(j.checkpoint.skills.loaded[0].resources['references/editing.md']);assert.deepEqual(j.fileIds,['input']);assert.deepEqual(j.deliveryFormats,['docx']);
});
test('mixed work combines relevant skills while unavailable or prohibited actions cannot be loaded',()=>{
 const j=job('不要联网，根据附件Excel统计数据，并生成Word报告',['xlsx','docx']);j.fileIds=['input'];
 const r=runtime(j,{files:[{id:'input',name:'原表.xlsx'}],capabilities:{artifacts:true,network:false,images:false}});r.prepare();
 assert.ok(names(j).includes('zhouzhi-spreadsheets'));assert.ok(names(j).includes('zhouzhi-documents'));
 assert.throws(()=>r.access({action:'read',name:'zhouzhi-research',resource:'SKILL.md'}),/没有可读取/);
 assert.throws(()=>r.access({action:'read',name:'zhouzhi-images',resource:'SKILL.md'}),/没有可读取/);
 assert.deepEqual(j.deliveryFormats,['xlsx','docx']);
});
test('chat never discovers or loads skill files, including a broken package root',()=>{
 const j=job('你好');j.interactionMode='chat';const r=runtime(j,{root:'/nonexistent/skills'});
 assert.deepEqual(r.prepare(),[]);assert.equal(r.context(),'');assert.equal(j.checkpoint.skills,undefined);
 assert.deepEqual(r.access({action:'list'}),{items:[]});
 const tools=createAssistantTools({job:j,session:{files:[],messages:[]},save(){},skills:r});assert.ok(!tools.definitions.some(s=>s.name==='zhouzhi_skills'));
});
test('skill resources are task scoped, reject traversal/symlinks and validate actual bytes',t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'zhouzhi-skills-'));fs.cpSync(base,root,{recursive:true});t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const j=job('生成Word文件',['docx']),r=runtime(j,{root});r.prepare();
 for(const resource of ['../../private/provider.json','/etc/passwd','references/../../secret.md','scripts/run.sh'])assert.throws(()=>r.access({action:'read',name:'zhouzhi-documents',resource}));
 const file=path.join(root,'zhouzhi-documents/references/editing.md');fs.appendFileSync(file,'tampered');
 assert.throws(()=>r.access({action:'read',name:'zhouzhi-documents',resource:'references/editing.md'}),/检查失败/);
 fs.unlinkSync(file);fs.symlinkSync(path.join(base,'zhouzhi-documents/references/editing.md'),file);
 assert.throws(()=>r.access({action:'read',name:'zhouzhi-documents',resource:'references/editing.md'}),/资源无效/);
});
test('restart preserves loaded hashes and detects changed skill versions before continuing',t=>{
 const j=job('生成PPT',['pptx']);runtime(j).prepare();const restored=structuredClone(j);runtime(restored).prepare();assert.deepEqual(names(restored),names(j));
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'zhouzhi-skill-version-'));fs.cpSync(base,root,{recursive:true});t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const p=path.join(root,'catalog.json'),c=JSON.parse(fs.readFileSync(p));c.skills.find(s=>s.kind==='presentations').version++;fs.writeFileSync(p,JSON.stringify(c));
 assert.throws(()=>runtime(restored,{root}).context(),/流程已更新/);
});
test('load/list operations execute through scoped tools with real receipts and never grant shell or image access',async()=>{
 const j=job('生成Word文件',['docx']),r=runtime(j);r.prepare();
 const tools=createAssistantTools({job:j,session:{files:[],messages:[]},save(){},skills:r});
 let response=await tools.execute('zhouzhi_skills',{action:'read',name:'zhouzhi-documents',resource:'references/editing.md'},'skill-ref');
 assert.equal(response.success,true);assert.equal(j.checkpoint.toolReceipts[0].tool,'zhouzhi_skills');
 response=await tools.execute('run_shell',{command:'anything'},'shell');assert.equal(response.success,false);
 response=await tools.execute('zhouzhi_generate_image',{slot:1,title:'image',prompt:'image',referenceIds:[],useBrandLogo:false,layout:'square'},'image');assert.equal(response.success,false);
});
test('reading a skill is not execution proof and verification binds to each actual delivered file',()=>{
 const j=job('制作Word',['docx']);runtime(j).prepare();j.status='completed';recordSkillOutcomes(j);assert.equal(j.checkpoint.skills.outcomes[0].status,'limited');
 j.files=[{id:'a',name:'a.docx'},{id:'b',name:'b.docx'}];j.checkpoint.contentChecks={0:{artifactId:'a',verifiedAt:'now'}};recordSkillOutcomes(j);assert.equal(j.checkpoint.skills.outcomes[0].status,'applied');
 j.checkpoint.contentChecks[1]={artifactId:'b',verifiedAt:'now'};recordSkillOutcomes(j);assert.equal(j.checkpoint.skills.outcomes[0].status,'verified');
 j.status='failed';recordSkillOutcomes(j);assert.equal(j.checkpoint.skills.outcomes[0].status,'incomplete');
 assert.equal(publicPayload(j).checkpoint,undefined);
});
test('work lifecycle passes loaded instructions to analysis and audit without adding an analysis call; chat remains lightweight',async()=>{
 for(const mode of ['work','chat']){
  const s={id:'skills-'+mode,interactionMode:mode,files:[],messages:[]},db={sessions:[s],jobs:[]},calls=[];
  const api=createAssistant({db,save(){},askAI:async(...a)=>{calls.push(a);if(a[2].properties.ready){assert.match(a[1],/workflows/);return{ready:true,checks:[{id:'request',status:'passed',reason:'完整规划'}]};}if(mode==='work'){assert.match(a[6].deliveryInstructions,/工作规范 文档制作/);return{answer:'文件已生成。',files:[{title:'通知',format:'docx',body:'正文'}]};}return{answer:'你好。'};},cancelAI:async()=>{},steerAI:async()=>false,fileContext:x=>x,imageInputs:()=>[],artifact:async(_t,_f,_b,_c,_r,_s,_p,_a,o)=>{o.onContentVerified({checked:true});return{id:o.artifactId,name:'通知.docx'};}});
  await api.submit(s.id,{message:mode==='work'?'生成一个Word工作通知':'你好'});
  for(let i=0;i<150&&!['completed','failed'].includes(db.jobs[0].status);i++)await new Promise(r=>setTimeout(r,2));
  assert.equal(db.jobs[0].status,'completed',db.jobs[0].error);
  if(mode==='work'){assert.equal(calls.length,2);assert.equal(db.jobs[0].checkpoint.skills.outcomes[0].status,'verified');assert.ok(skillReview(db.jobs[0])[0].checks.length);}
  else{assert.equal(calls.length,1);assert.equal(db.jobs[0].checkpoint.skills,undefined);assert.ok(!calls[0][6].tools.definitions.some(s=>s.name==='zhouzhi_skills'));}
 }
});

test('audit schema binds workflow review to exact task step IDs rather than adding invented checks',()=>{
 const s=taskAuditSchemaFor({steps:[{id:'request'},{id:'notice'}]});
 const passed=id=>({id,status:'passed',reason:'checked'});
 assert.equal(matchesOutputSchema({ready:true,checks:[passed('request'),passed('notice')]},s),true);
 assert.equal(matchesOutputSchema({ready:true,checks:[passed('request'),passed('notice'),passed('content_format')]},s),false);
 assert.equal(matchesOutputSchema({ready:true,checks:[passed('request'),passed('entity_file_check')]},s),false);
 assert.equal(matchesOutputSchema({ready:true,checks:[passed('request')]},s),false);
});

test('reading workflow instructions cannot be used as proof that a business step is complete',()=>{
 const j=job('核对金额');j.checkpoint.toolReceipts=[{tool:'zhouzhi_skills',evidenceId:'read-skill'}];
 assert.throws(()=>updateTaskPlan(j,[{id:'amount',title:'金额核对',criterion:'计算总额',status:'completed',evidence:['read-skill'],fileIds:[],readMode:'relevant'}],[]),/证据/);
});
