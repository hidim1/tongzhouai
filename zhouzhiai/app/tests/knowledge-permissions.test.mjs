import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import {once} from 'node:events';
import {knowledgeMembers,knowledgeAllowed,membraneAllowed,memberWorkspacePayload} from '../server/member-permissions.mjs';
import {memberRouteAllowed} from '../server/member-policy.mjs';
import {installMemberGateway} from '../server/member-gateway.mjs';
import {knowledgeAvailable,knowledgeLookup} from '../server/knowledge-reference.mjs';
import {MemberPool} from '../server/member-pool.mjs';
import {createAssistantTools} from '../server/assistant-tools.mjs';
const member=username=>({id:'member-'+'a'.repeat(32),username,role:'member'});
const permitted=['zhouzhi01','zhouzhi02','zhouzhi03','zhouzhi04','zhouzhi05','zhouzhi08','zhouzhics'];
const denied=['zhouzhi06','zhouzhi07','zhouzhi09','zhouzhi10','zhouzhi11','zhouzhi12','unknown','ZHOUZHI01'];
test('knowledge follows budget with 09/10 excluded and the explicit test account allowed in both',()=>{
 assert.deepEqual(knowledgeMembers,permitted);
 for(const name of permitted){assert(knowledgeAllowed(member(name)));assert(membraneAllowed(member(name)));}
 for(const name of denied)assert.equal(knowledgeAllowed(member(name)),false,name);
 for(const name of ['zhouzhi09','zhouzhi10'])assert(membraneAllowed(member(name)));
 assert(knowledgeAllowed({role:'admin'}));assert.equal(knowledgeAllowed({role:'guest',username:'zhouzhi01'}),false);
});
test('knowledge HTTP policy denies all methods and encoded paths without blocking ordinary assistant requests',()=>{
 for(const name of denied)for(const method of ['GET','HEAD','POST','PUT','PATCH','DELETE']){
  for(const route of ['/api/knowledge/status','/api/knowledge/tips','/api/knowledge/tips?format=2','/api/knowledge/questions','/api/knowledge/questions/stop','/api/knowledge/admin/ai','/api/%6bnowledge/status','/api/knowledge%2fquestions'])assert.equal(memberRouteAllowed({path:route,method},member(name)),false,`${name} ${method} ${route}`);
 }
 for(const name of permitted){for(const method of ['GET','HEAD','POST'])assert(memberRouteAllowed({path:'/api/knowledge/questions',method},member(name)));assert.equal(memberRouteAllowed({path:'/api/knowledge/admin/ai',method:'GET'},member(name)),false);}
 for(const name of [...permitted,...denied])assert(memberRouteAllowed({path:'/api/preview/sessions',method:'GET'},member(name)));
});
test('restricted workers cannot discover or read shared manuals through assistant tools; payload separates budget and knowledge',async t=>{
 const data=fs.mkdtempSync(path.join(os.tmpdir(),'knowledge-tool-entitlement-'));t.after(()=>fs.rmSync(data,{recursive:true,force:true}));fs.mkdirSync(path.join(data,'knowledge'));fs.writeFileSync(path.join(data,'knowledge/knowledge.sqlite3'),'synthetic discovery marker');
 const mode=process.env.ZHOUZHI_MEMBER_MODE,name=process.env.ZHOUZHI_MEMBER_USERNAME;
 const priorData=process.env.ZHOUZHI_KNOWLEDGE_DATA;process.env.ZHOUZHI_KNOWLEDGE_DATA=data;
 process.env.ZHOUZHI_MEMBER_MODE='1';process.env.ZHOUZHI_MEMBER_USERNAME='zhouzhi09';
 try{
  const boot=memberWorkspacePayload({path:'/api/bootstrap'},{projects:[{id:'keep'}],capabilities:{other:true}});
  assert.equal(boot.capabilities.knowledge,false);assert.equal(boot.capabilities.membrane,true);assert.equal(boot.projects[0].id,'keep');assert.equal(boot.capabilities.other,true);
  assert.equal(knowledgeAvailable(data),false);assert.throws(()=>knowledgeLookup(data,{query:'离心泵'}),/无权读取/);
  const options={session:{files:[]},job:{status:'running',message:'查询泵资料',fileIds:[],deliveryFormats:[]},save(){}};
  const tools=createAssistantTools(options);assert(!tools.definitions.some(t=>t.name==='zhouzhi_knowledge'));
  const forced=await tools.execute('zhouzhi_knowledge',{query:'离心泵',offset:0,limit:1},'forced');assert.equal(forced.success,false);
  process.env.ZHOUZHI_MEMBER_USERNAME='zhouzhics';assert.equal(memberWorkspacePayload({path:'/api/bootstrap'},{}).capabilities.knowledge,true);
  assert.equal(knowledgeAvailable(data),true);assert(createAssistantTools(options).definitions.some(t=>t.name==='zhouzhi_knowledge'));
 }finally{if(mode===undefined)delete process.env.ZHOUZHI_MEMBER_MODE;else process.env.ZHOUZHI_MEMBER_MODE=mode;if(name===undefined)delete process.env.ZHOUZHI_MEMBER_USERNAME;else process.env.ZHOUZHI_MEMBER_USERNAME=name;if(priorData===undefined)delete process.env.ZHOUZHI_KNOWLEDGE_DATA;else process.env.ZHOUZHI_KNOWLEDGE_DATA=priorData;}
});
test('gateway rejects all denied accounts before opening shared tips or spawning a worker, including forged identity fields',async t=>{
 const app=express(),up=express();up.use((_req,res)=>res.json({ok:true}));const worker=up.listen(0,'127.0.0.1');await once(worker,'listening');
 const server=app.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>{server.closeAllConnections();server.close();worker.closeAllConnections();worker.close();});
 const base='http://127.0.0.1:'+server.address().port;let name='zhouzhi09',workers=0;
 installMemberGateway(app,{root:process.cwd(),data:'/nonexistent',origin:base,registry:{authenticate:()=>member(name)},pool:{get:async()=>{workers++;return worker.address().port;},close(){}}});
 const request=(route,method='GET')=>fetch(base+route,{method,headers:{'X-Zhouzhi-Installation':'a'.repeat(64),Cookie:'zhouzhi_member='+'b'.repeat(64),Origin:base,'X-Tongzhou-Client':'workspace','Content-Type':'application/json','X-Zhouzhi-Member-Username':'zhouzhics',...(method==='POST'?{}:{})},...(method==='POST'?{body:JSON.stringify({username:'zhouzhics',role:'admin',component:'test',problem:'test',requestId:'do_not_run_123'})}:{})});
 for(name of denied){for(const route of ['/api/knowledge/status','/api/knowledge/tips','/api/knowledge/tips?format=2','/api/knowledge/questions','/api/knowledge/questions/stop'])for(const method of ['GET','POST']){const r=await request(route,method);assert.equal(r.status,403);await r.text();}}
 assert.equal(workers,0);
 for(name of ['zhouzhi01','zhouzhics']){let r=await request('/api/knowledge/status');assert.equal(r.status,200);assert.equal((await r.json()).questionsEnabled,true);r=await request('/api/knowledge/questions');assert.equal(r.status,200);await r.text();}
 assert.equal(workers,2);
});
test('real isolated workers deny 09/10 knowledge including retained diagnosis history, while test account keeps both modules',async t=>{
 const data=fs.mkdtempSync(path.join(os.tmpdir(),'knowledge-entitlement-'));t.after(()=>fs.rmSync(data,{recursive:true,force:true}));
 const root=path.resolve(import.meta.dirname,'..'),pool=new MemberPool({root,data,env:{...process.env,TONGZHOU_NO_AUTO_CONNECT:'1'}});t.after(()=>pool.close());
 for(const [index,username]of ['zhouzhi09','zhouzhi10','zhouzhics'].entries()){
  const user={id:'member-'+String(index+1).repeat(32),role:'member',username};const dir=path.join(data,'members',user.id,'preview');fs.mkdirSync(dir,{recursive:true});
  const history=path.join(dir,'knowledge-diagnoses.json');fs.writeFileSync(history,JSON.stringify([{id:'old',status:'completed',result:{summary:'retained private diagnosis'}}]));const before=fs.readFileSync(history);
  const port=await pool.get(user),base='http://127.0.0.1:'+port;
  const boot=await(await fetch(base+'/api/bootstrap')).json();assert.equal(boot.capabilities.membrane,true);assert.equal(boot.capabilities.knowledge,username==='zhouzhics');
  for(const route of ['/api/knowledge/status','/api/knowledge/tips','/api/knowledge/questions']){const r=await fetch(base+route);assert.equal(r.status,username==='zhouzhics'?200:403,`${username} ${route}`);await r.text();}
  if(username!=='zhouzhics')for(const route of ['/api/knowledge/questions','/api/knowledge/questions/stop']){const r=await fetch(base+route,{method:'POST',headers:{'Content-Type':'application/json','X-Tongzhou-Client':'workspace'},body:'{}'});assert.equal(r.status,403);await r.text();}
  assert.deepEqual(fs.readFileSync(history),before);
 }
});
