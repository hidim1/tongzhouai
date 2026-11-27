import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {once} from 'node:events';
import {membraneMembers,membraneAllowed,membraneRouteAllowed,memberWorkspacePayload,previewResourceAllowed} from '../server/member-permissions.mjs';
import {installMemberGateway} from '../server/member-gateway.mjs';
const member=username=>({id:'member-'+'a'.repeat(32),role:'member',username});
test('the eight regular budget members and the explicit test account are entitled; admin retains access',()=>{
 assert.deepEqual(membraneMembers,['zhouzhi01','zhouzhi02','zhouzhi03','zhouzhi04','zhouzhi05','zhouzhi08','zhouzhi09','zhouzhi10','zhouzhics']);
 for(const u of membraneMembers)assert.equal(membraneAllowed(member(u)),true);
 for(const u of ['zhouzhi06','zhouzhi07','zhouzhi11','zhouzhi12','unknown','ZHOUZHI01'])assert.equal(membraneAllowed(member(u)),false);
 assert.equal(membraneAllowed({role:'admin'}),true);assert.equal(membraneAllowed({username:'zhouzhi01'}),false);
});
test('restricted workers hide old membrane data and protect shared job/output URLs without blocking assistant work',()=>{
 process.env.ZHOUZHI_MEMBER_MODE='1';process.env.ZHOUZHI_MEMBER_USERNAME='zhouzhi12';
 try{
 const db={jobs:[{id:'chat',type:'general',sessionId:'s',files:[{id:'doc'}]},{id:'estimate',type:'ai-estimate',projectId:'p',files:[{id:'budget'}]}],versions:[{id:'v',outputs:[{id:'excel'}]}]};
 for(const p of ['/api/projects','/api/projects/p/files/f','/api/preview/projects/p/estimate','/api/preview/versions/v/export','/api/preview/images/i','/api/preview/archive/projects/p/restore','/api/preview/%70rojects/p/files'])assert.equal(membraneRouteAllowed({path:p}),false,p);
 for(const p of ['/api/preview/jobs/estimate/cancel','/api/preview/jobs/missing/cancel','/api/preview/outputs/budget','/api/preview/outputs/excel','/api/preview/outputs/missing'])assert.equal(previewResourceAllowed({path:p},db),false,p);
 for(const p of ['/api/preview/sessions/s/tasks','/api/preview/jobs/chat/cancel','/api/preview/outputs/doc'])assert.equal(previewResourceAllowed({path:p},db),true,p);
 const original={sessions:[{id:'s'}],jobs:db.jobs,versions:db.versions,images:[{id:'i'}],templates:[{id:'t'}],archived:[{type:'sessions'},{type:'projects'}]};
 const filtered=memberWorkspacePayload({path:'/api/preview/state'},original);assert.equal(filtered.jobs.length,1);assert.deepEqual(filtered.sessions,original.sessions);for(const k of ['versions','images','templates'])assert.deepEqual(filtered[k],[]);assert.deepEqual(filtered.archived,[{type:'sessions'}]);assert.equal(original.jobs.length,2);
 const boot=memberWorkspacePayload({path:'/api/bootstrap'},{projects:[1],jobs:[2],sessions:[3]});assert.equal(boot.capabilities.membrane,false);assert.deepEqual(boot.projects,[]);
 process.env.ZHOUZHI_MEMBER_USERNAME='zhouzhi01';assert.equal(membraneRouteAllowed({path:'/api/projects'}),true);assert.equal(previewResourceAllowed({path:'/api/preview/outputs/budget'},db),true);
 }finally{delete process.env.ZHOUZHI_MEMBER_MODE;delete process.env.ZHOUZHI_MEMBER_USERNAME;}
});
test('gateway denies direct membrane API requests for unauthorized authenticated accounts before worker startup',async t=>{
 const app=express(),up=express();up.use((_req,res)=>res.json({ok:true}));const worker=up.listen(0,'127.0.0.1');await once(worker,'listening');
 const server=app.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>{server.closeAllConnections();server.close();worker.closeAllConnections();worker.close();});
 const base='http://127.0.0.1:'+server.address().port;let name='zhouzhi12',calls=0;
 installMemberGateway(app,{root:process.cwd(),data:'/tmp',origin:base,registry:{authenticate:()=>member(name)},pool:{get:async()=>{calls++;return worker.address().port;},close(){}}});
 const req=(p,body)=>fetch(base+p,{method:body?'POST':'GET',headers:{'X-Zhouzhi-Installation':'a'.repeat(64),Cookie:'zhouzhi_member='+'b'.repeat(64),...(body?{Origin:base,'X-Tongzhou-Client':'workspace','Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
 for(const p of ['/api/projects','/api/preview/projects/p/estimate','/api/preview/versions/v/export']){const r=await req(p,{username:'zhouzhi01',role:'admin'});assert.equal(r.status,403);await r.text();}assert.equal(calls,0);
 let r=await req('/api/preview/sessions/s/tasks',{message:'hello'});assert.equal(r.status,200);await r.text();assert.equal(calls,1);
 name='zhouzhi01';r=await req('/api/preview/projects/p/estimate',{parameters:{}});assert.equal(r.status,200);await r.text();assert.equal(calls,2);
});
test('real member worker enforces budget denial and serves assistant files, even with retained old projects',async t=>{
 const fs=await import('node:fs'),os=await import('node:os'),path=await import('node:path');const {MemberPool}=await import('../server/member-pool.mjs');
 const data=fs.mkdtempSync(path.join(os.tmpdir(),'zhouzhi-entitlement-worker-'));t.after(()=>fs.rmSync(data,{recursive:true,force:true}));
 const user=member('zhouzhi12'),dir=path.join(data,'members',user.id);fs.mkdirSync(path.join(dir,'preview'),{recursive:true});
 const doc=path.join(dir,'chat.txt'),budget=path.join(dir,'budget.txt');fs.writeFileSync(doc,'assistant document');fs.writeFileSync(budget,'restricted budget');
 fs.writeFileSync(path.join(dir,'workspace.json'),JSON.stringify({version:2,brand:'舟知',projects:[{id:'p',name:'old project',files:[],artifacts:[]}],sessions:[],jobs:[]}));
 fs.writeFileSync(path.join(dir,'preview/preview.json'),JSON.stringify({sessions:[{id:'s',name:'chat',interactionMode:'work',messages:[],files:[]}],jobs:[{id:'chat',type:'general',sessionId:'s',status:'completed',files:[{id:'doc',name:'chat.txt',path:doc}]},{id:'budget',type:'ai-estimate',projectId:'p',status:'completed',files:[{id:'cost',name:'budget.txt',path:budget}]}],versions:[],images:[]}));
 const root=path.resolve(import.meta.dirname,'..'),pool=new MemberPool({root,data,env:{...process.env,TONGZHOU_NO_AUTO_CONNECT:'1'}});t.after(()=>pool.close());
 const port=await pool.get(user),base='http://127.0.0.1:'+port;
 let r=await fetch(base+'/api/bootstrap');assert.equal(r.status,200);let v=await r.json();assert.equal(v.capabilities.membrane,false);assert.deepEqual(v.projects,[]);
 v=await(await fetch(base+'/api/preview/state')).json();assert.equal(v.sessions.length,1);assert.equal(v.jobs.length,1);assert.equal(v.jobs[0].id,'chat');
 for(const p of ['/api/projects','/api/preview/projects/p/estimate','/api/preview/jobs/budget/cancel','/api/preview/outputs/cost','/api/preview/outputs/%63ost']){r=await fetch(base+p,{method:p.includes('outputs')?'GET':'POST',headers:{'X-Tongzhou-Client':'workspace','Content-Type':'application/json'},body:p.includes('outputs')?undefined:'{}'});assert.equal(r.status,403,p);await r.text();}
 r=await fetch(base+'/api/preview/outputs/doc');assert.equal(r.status,200);assert.equal(await r.text(),'assistant document');
 r=await fetch(base+'/api/preview/sessions',{method:'POST',headers:{'X-Tongzhou-Client':'workspace','Content-Type':'application/json'},body:JSON.stringify({name:'new chat',interactionMode:'chat'})});assert.equal(r.status,200);assert.equal((await r.json()).interactionMode,'chat');
 assert.equal(fs.readFileSync(budget,'utf8'),'restricted budget');
});
