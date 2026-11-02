import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createHash} from 'node:crypto';
import {createSkillRuntime} from '../server/assistant-skills.mjs';
import {createAssistantTools} from '../server/assistant-tools.mjs';
import {updateTaskPlan} from '../server/assistant-workflow.mjs';
// Original test fixtures exercise full package loading without redistributing host materials.
const own=path.resolve(import.meta.dirname,'../assistant-skills');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'skill-library-fixture-'));
after(()=>fs.rmSync(root,{recursive:true,force:true}));
fs.copyFileSync(path.join(own,'catalog.json'),path.join(root,'catalog.json'));
const ownCatalog=JSON.parse(fs.readFileSync(path.join(own,'catalog.json')));
for(const skill of ownCatalog.skills)fs.cpSync(path.join(own,skill.name),path.join(root,skill.name),{recursive:true});
const adapters={documents:'zhouzhi-documents',spreadsheets:'zhouzhi-spreadsheets',presentations:'zhouzhi-presentations',pdf:'zhouzhi-source-review',imagegen:'zhouzhi-images',visualize:null,'template-creator':null};
const bundles=Object.entries(adapters).map(([id,adapter])=>{
 const resources={},materials={'SKILL.md':Buffer.from('Original fixture instructions for '+id+'\n'+(id==='spreadsheets'?'Spreadsheet fixture coverage.\n'.repeat(2600):'Keep task evidence and explicit file scope.\n')),'references/guide.md':Buffer.from('Original reference fixture.\n'.repeat(70)),'scripts/example.py':Buffer.from('print("test fixture, never executed")\n'),'assets/example.png':Buffer.from([137,80,78,71,13,10,26,10])};
 for(const [name,bytes] of Object.entries(materials)){const target=path.join(root,'upstream',id,name);fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,bytes);resources[name]={bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex'),text:!name.endsWith('.png')};}
 return {id,adapter,version:'fixture-1',status:adapter?'mapped':'stored',limitations:'Original test fixture; no executable tools.',resources};
});
fs.writeFileSync(path.join(root,'library.json'),JSON.stringify({version:1,bundles,excluded:['code-writing','computer-control']}));
const manifest=JSON.parse(fs.readFileSync(path.join(root,'library.json')));
const job=(formats=['docx'])=>({id:'full-skills',message:'按附件制作成果',interactionMode:'work',status:'running',files:[],fileIds:['source'],deliveryFormats:formats,checkpoint:{}});
const runtime=(j,extra={})=>createSkillRuntime({root,job:j,files:[{id:'source',name:'资料.pdf'}],capabilities:{artifacts:true,network:false,images:true},...extra});
test('all selected full packages retain exact bytes, not shortened summaries',()=>{
 assert.deepEqual(manifest.bundles.map(b=>b.id),['documents','spreadsheets','presentations','pdf','imagegen','visualize','template-creator']);
 let count=0;
 for(const b of manifest.bundles)for(const [name,meta] of Object.entries(b.resources)){
  const bytes=fs.readFileSync(path.join(root,'upstream',b.id,name));
  assert.equal(bytes.length,meta.bytes);assert.equal(createHash('sha256').update(bytes).digest('hex'),meta.sha256);count++;
 }
 assert.equal(count,28);
 assert.ok(manifest.bundles.find(b=>b.id==='spreadsheets').resources['SKILL.md'].bytes>60000);
 assert.ok(manifest.excluded.includes('code-writing'));assert.ok(manifest.excluded.includes('computer-control'));
});
test('app-owned skill adapters work without optional upstream packages',t=>{
 const copy=fs.mkdtempSync(path.join(os.tmpdir(),'skills-own-only-'));t.after(()=>fs.rmSync(copy,{recursive:true,force:true}));
 fs.copyFileSync(path.join(own,'catalog.json'),path.join(copy,'catalog.json'));
 for(const skill of ownCatalog.skills)fs.cpSync(path.join(own,skill.name),path.join(copy,skill.name),{recursive:true});
 const j=job(),r=runtime(j,{root:copy});assert.ok(r.context().includes('舟知宿主适配规则'));assert.deepEqual(r.resourceAccess({action:'list'}),{items:[],unavailable:[]});
});
test('relevant full main instructions load intact and host adapters follow them',()=>{
 const j=job(['docx','xlsx','pptx']),r=runtime(j),context=r.context();
 for(const id of ['documents','spreadsheets','presentations','pdf','imagegen']){
  const main=fs.readFileSync(path.join(root,'upstream',id,'SKILL.md'),'utf8');assert.ok(context.includes(main),id);
 }
 assert.ok(context.lastIndexOf('舟知宿主适配规则')>context.indexOf('完整来源规范'));
 assert.equal(j.checkpoint.skills.library.length,5);
 assert.ok(j.checkpoint.skills.library.every(b=>b.mainLoaded));
 assert.ok(!context.includes('完整来源规范 visualize'));
 assert.ok(!context.includes('完整来源规范 template-creator'));
 const list=r.resourceAccess({action:'list'});assert.equal(list.unavailable.length,2);
});
test('nested references page without truncation; binaries and scripts cannot execute',()=>{
 const j=job(),r=runtime(j),b=manifest.bundles[0];
 const resource=Object.keys(b.resources).find(p=>p.includes('/')&&p.endsWith('.md'));
 let offset=0,joined='';
 do{const page=r.resourceAccess({action:'read',bundle:'documents',resource,offset,limit:251});assert.equal(page.executable,false);joined+=page.content;offset=page.nextOffset;}while(offset!==null);
 assert.equal(joined,fs.readFileSync(path.join(root,'upstream/documents',resource),'utf8'));
 const script=Object.keys(b.resources).find(p=>p.endsWith('.py'));
 assert.equal(r.resourceAccess({action:'read',bundle:'documents',resource:script,limit:100}).executable,false);
 const binary=Object.keys(b.resources).find(p=>!b.resources[p].text);
 assert.equal(r.resourceAccess({action:'read',bundle:'documents',resource:binary}).content,undefined);
 for(const resource of ['/etc/passwd','../SKILL.md','scripts/../../../secret','not-in-manifest.md'])assert.throws(()=>r.resourceAccess({action:'read',bundle:'documents',resource}));
 assert.throws(()=>r.resourceAccess({action:'read',bundle:'visualize',resource:'SKILL.md'}));
});
test('integrity, symlinks and resumed package version changes fail closed',t=>{
 const copy=fs.mkdtempSync(path.join(os.tmpdir(),'full-skill-'));fs.cpSync(root,copy,{recursive:true});t.after(()=>fs.rmSync(copy,{recursive:true,force:true}));
 const j=job();runtime(j,{root:copy}).context();
 const main=path.join(copy,'upstream/documents/SKILL.md'),bytes=fs.readFileSync(main);
 fs.appendFileSync(main,'tamper');assert.throws(()=>runtime(j,{root:copy}).context(),/检查失败/);
 fs.writeFileSync(main,bytes);fs.unlinkSync(main);fs.symlinkSync(path.join(root,'upstream/documents/SKILL.md'),main);
 assert.throws(()=>runtime(j,{root:copy}).context(),/范围无效/);fs.unlinkSync(main);fs.writeFileSync(main,bytes);
 const p=path.join(copy,'library.json'),m=JSON.parse(fs.readFileSync(p));m.bundles[0].version='changed';fs.writeFileSync(p,JSON.stringify(m));
 assert.throws(()=>runtime(j,{root:copy}).context(),/规范已更新/);
});
test('chat has no new tool or package load and instruction reads never prove task completion',async()=>{
 const j=job();j.interactionMode='chat';const r=runtime(j,{root:'/nonexistent'});assert.equal(r.context(),'');
 const tools=createAssistantTools({job:j,session:{files:[],messages:[]},save(){},skills:r});
 assert.ok(!tools.definitions.some(t=>t.name==='zhouzhi_skill_resource'));assert.equal(j.checkpoint.skills,undefined);
 const w=job();w.checkpoint.toolReceipts=[{tool:'zhouzhi_skill_resource',evidenceId:'only-instructions'}];
 assert.throws(()=>updateTaskPlan(w,[{id:'write',title:'写正文',criterion:'实际交付',status:'completed',evidence:['only-instructions'],fileIds:[],readMode:'relevant'}],[]),/证据/);
 const work=runtime(w),tool=createAssistantTools({job:w,session:{files:[],messages:[]},save(){},skills:work});
 const read=await tool.execute('zhouzhi_skill_resource',{action:'read',bundle:'documents',resource:'SKILL.md',offset:0,limit:100},'read');assert.equal(read.success,true);
 const shell=await tool.execute('run_shell',{command:'echo nope'},'shell');assert.equal(shell.success,false);
});
