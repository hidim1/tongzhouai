import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import express from 'express';import {once} from 'node:events';
import {knowledgeSummary} from '../server/knowledge-status.mjs';import {KnowledgeStore} from '../server/knowledge-store.mjs';import {memberRouteAllowed} from '../server/member-policy.mjs';import {installMemberGateway} from '../server/member-gateway.mjs';
test('public knowledge readiness is aggregate only and never creates an empty database',t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'knowledge-public-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 assert.equal(knowledgeSummary(root,{admin:true}).available,false);assert.equal(fs.existsSync(path.join(root,'knowledge')),false);
 const store=new KnowledgeStore({dataDir:root});store.close();const summary=knowledgeSummary(root,{admin:true});
 assert.deepEqual(Object.keys(summary).sort(),['available','documents','ocr','questionsEnabled','searchEnabled']);assert.equal(summary.searchEnabled,false);assert.equal(summary.questionsEnabled,true);assert.equal(summary.available,true);
 const text=JSON.stringify(summary);for(const term of ['sqlite','source_url','model','provider','/Users','/Volumes','SHA256','parser_version','textCharacters'])assert.ok(!text.includes(term));
});
test('member knowledge route allows only status reads and never opens documents/search/mutations',()=>{
 const user={role:'member',username:'zhouzhi01'};
 for(const method of ['GET','HEAD'])assert.equal(memberRouteAllowed({path:'/api/knowledge/status',method},user),true);
 for(const method of ['POST','PUT','PATCH','DELETE'])assert.equal(memberRouteAllowed({path:'/api/knowledge/status',method},user),false);
 for(const p of ['/api/knowledge','/api/knowledge/files','/api/knowledge/search','/api/knowledge/ask','/api/knowledge/admin/ai','/api/knowledge/admin/ai/stop','/api/knowledge/status/../../files'])assert.equal(memberRouteAllowed({path:p,method:'GET'},user),false);
});
test('authenticated members receive placeholder without admin metrics without spawning a member worker; anonymous users are denied',async t=>{
 const data=fs.mkdtempSync(path.join(os.tmpdir(),'knowledge-gateway-'));t.after(()=>fs.rmSync(data,{recursive:true,force:true}));const store=new KnowledgeStore({dataDir:data});store.close();
 const app=express(),server=app.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>{server.closeAllConnections();server.close();});const base='http://127.0.0.1:'+server.address().port;let authenticated=true,workers=0;
 installMemberGateway(app,{root:process.cwd(),data,origin:base,registry:{authenticate:()=>authenticated?{id:'member-'+'a'.repeat(32),role:'member',username:'zhouzhi01'}:null},pool:{get:async()=>{workers++;throw Error('must not spawn');},close(){}}});
 const headers={'X-Zhouzhi-Installation':'a'.repeat(64),Cookie:'zhouzhi_member='+'b'.repeat(64)};
 let r=await fetch(base+'/api/knowledge/status',{headers});assert.equal(r.status,200);assert.deepEqual(await r.json(),{searchEnabled:false,questionsEnabled:true});assert.equal(workers,0);r=await fetch(base+'/api/knowledge/tips',{headers});assert.equal(r.status,200);assert.deepEqual(await r.json(),{tips:[]});
 r=await fetch(base+'/api/knowledge/status',{method:'POST',headers:{...headers,Origin:base,'X-Tongzhou-Client':'workspace'}});assert.equal(r.status,403);authenticated=false;r=await fetch(base+'/api/knowledge/status',{headers});assert.equal(r.status,401);assert.equal(workers,0);
});
test('knowledge entry uses its own capability and provides readiness rather than a premature search UI',()=>{
 const page=fs.readFileSync(new URL('../src/Preview.tsx',import.meta.url),'utf8'),knowledge=fs.readFileSync(new URL('../src/KnowledgeLibrary.tsx',import.meta.url),'utf8');
 assert.match(page,/BookOpen size=\{20\}\/\>膜设备知识库/);assert.ok(page.includes("nav==='knowledge'?(boot.capabilities?.knowledge===false?null:<KnowledgeLibrary projects={boot.projects} admin={boot.role==='admin'}"));assert.ok(page.includes("nav==='knowledge'?'膜设备知识库'"));
 assert.ok(knowledge.includes("fetch('/api/knowledge/status'"));assert.ok(knowledge.includes('<KnowledgeDiagnosis connected={aiConnected} projects={projects}/>'));assert.ok(!/<input|<textarea|dangerouslySetInnerHTML/.test(knowledge));assert.ok(knowledge.includes("const manage=admin&&view==='manage'"));assert.deepEqual(knowledgeSummary('/nonexistent'),{searchEnabled:false,questionsEnabled:true});assert.ok(!knowledge.includes('/api/knowledge/search'));assert.ok(knowledge.includes('controller.abort()'));
});
