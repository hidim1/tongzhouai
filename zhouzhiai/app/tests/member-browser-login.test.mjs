import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import {once} from 'node:events';
import express from 'express';
import {MemberRegistry} from '../server/member-registry.mjs';
import {installMemberGateway,browserMemberPage,memberPage} from '../server/member-gateway.mjs';
import {createAccessGuard,hashPassword} from '../server/access.mjs';

const password='isolated-browser-login-password',device='d'.repeat(64),browser='b'.repeat(64),otherBrowser='c'.repeat(64);
function fixture(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'zhouzhi-browser-auth-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const registry=new MemberRegistry(path.join(dir,'private/members.json'));
 const issued=registry.provision(10,password);
 registry.activate(issued[0].username,issued[0].activationCode,device);
 registry.activate(issued[1].username,issued[1].activationCode,device);
 registry.data.users[0].email='member-one@example.test';registry.save();
 return{dir,registry,issued};
}
test('browser login preserves activation, desktop sessions and account permissions; session channels cannot be exchanged',t=>{
 const {registry:r}=fixture(t),before=structuredClone(r.data.users);
 const desktop=r.login('zhouzhi01',password,device);
 const web=r.loginBrowser('MEMBER-ONE@EXAMPLE.TEST',password,browser);
 assert.equal(r.authenticateBrowser(web,browser)?.username,'zhouzhi01');
 assert.equal(r.authenticate(web,device),null);
 assert.equal(r.authenticate(web,browser),null);
 assert.equal(r.authenticateBrowser(desktop,browser),null);
 assert.equal(r.authenticateBrowser(web,otherBrowser),null);
 assert.equal(r.authenticate(desktop,device)?.username,'zhouzhi01');
 assert.throws(()=>r.login('zhouzhi01',password,otherBrowser),/不匹配/);
 assert.throws(()=>r.loginBrowser('zhouzhi03',password,browser),/尚未激活/);
 assert.deepEqual(r.data.users,before);
 const restarted=new MemberRegistry(r.file);
 assert.equal(restarted.authenticateBrowser(web,browser)?.role,'member');
 r.data.users[0].disabled=true;assert.equal(r.authenticateBrowser(web,browser),null);r.data.users[0].disabled=false;
 r.logout(web);assert.equal(r.authenticateBrowser(web,browser),null);assert.ok(r.authenticate(desktop,device));
});
test('exempt test account can log in in browser without changing activation; guessing limits and write rollback remain',t=>{
 const {registry:r}=fixture(t);r.addMember('zhouzhics',password);r.disableTestActivation('zhouzhics');
 const before=structuredClone(r.data.users),token=r.loginBrowser('zhouzhics',password,browser);
 assert.equal(r.authenticateBrowser(token,browser)?.username,'zhouzhics');assert.deepEqual(r.data.users,before);
 for(let i=0;i<6;i++)assert.throws(()=>r.loginBrowser('zhouzhi01','wrong',browser,'limited-address'),/不正确/);
 assert.throws(()=>r.loginBrowser('zhouzhi01',password,browser,'limited-address'),/次数过多/);
 const sessions=structuredClone(r.data.sessions),save=r.save;r.save=()=>{throw Error('isolated persistence failure');};
 assert.throws(()=>r.loginBrowser('zhouzhi01',password,otherBrowser,'other-address'),/persistence failure/);
 assert.deepEqual(r.data.sessions,sessions);r.save=save;
 r.resetActivation('zhouzhics','ZZ-'+('ABCD1234-'.repeat(5)).slice(0,-1));assert.equal(r.authenticateBrowser(token,browser),null);
});

const raw=(base,route,{method='GET',headers={},body}={})=>new Promise((resolve,reject)=>{
 const req=http.request(base+route,{method,headers},res=>{const chunks=[];res.on('data',c=>chunks.push(c));res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,text:Buffer.concat(chunks).toString()}));});
 req.on('error',reject);req.end(body);
});
function cookies(response,previous=''){
 const jar=new Map(previous.split('; ').filter(Boolean).map(s=>{const i=s.indexOf('=');return[s.slice(0,i),s.slice(i+1)];}));
 for(const value of response.headers['set-cookie']||[]){const pair=value.split(';')[0],i=pair.indexOf('=');jar.set(pair.slice(0,i),pair.slice(i+1));}
 return [...jar].map(([k,v])=>k+'='+v).join('; ');
}
test('real HTTP browser entry rotates an HttpOnly identity and isolates two member workspaces; admin and origin checks stay closed',async t=>{
 const {dir,registry:r}=fixture(t),usersBefore=structuredClone(r.data.users),workers=new Map();
 const pool={registry:r,async get(user){
  if(workers.has(user.id))return workers.get(user.id).server.address().port;
  const app=express(),sessions=[];app.use(express.json());
  app.get('/api/bootstrap',(req,res)=>res.json({role:'member',username:user.username,cookiesForwarded:!!req.headers.cookie}));
  app.get('/api/preview/state',(_req,res)=>res.json({sessions}));
  app.post('/api/preview/sessions',(req,res)=>{sessions.push({name:req.body.name});res.json({ok:true});});
  app.get('/',(_req,res)=>res.type('html').send('独立工作区 '+user.username));
  const server=app.listen(0,'127.0.0.1');await once(server,'listening');workers.set(user.id,{server,sessions});return server.address().port;
 },close(){for(const {server} of workers.values()){server.closeAllConnections();server.close();}}};
 const app=express();const origin='https://members.example';
 installMemberGateway(app,{root:path.resolve(import.meta.dirname,'..'),data:dir,origin,registry:r,pool});
 app.use((_req,res)=>res.status(418).send('administrator fallback must not be reached'));
 const server=app.listen(0,'127.0.0.1');await once(server,'listening');
 t.after(()=>{pool.close();server.closeAllConnections();server.close();});
 const base='http://127.0.0.1:'+server.address().port;
 const request=(route,o={})=>raw(base,route,{...o,headers:{Host:'members.example',...o.headers}});
 const login=async(username)=>{
  const page=await request('/member/login');assert.equal(page.status,200);assert.match(page.text,/普通账号网页登录/);assert.match(page.text,/管理员登录/);
  assert.equal(page.headers['referrer-policy'],'same-origin');
  const jar=cookies(page);assert.match(page.headers['set-cookie'][0],/HttpOnly; SameSite=Strict; Path=\/; Secure/);
  const result=await request('/member/login',{method:'POST',headers:{Origin:origin,Cookie:jar,'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({username,password}).toString()});
  assert.equal(result.status,303);const signed=cookies(result,jar);assert.notEqual(signed.split('; ')[0],jar);
  return signed;
 };
 const a=await login('member-one@example.test'),b=await login('zhouzhi02');
 const adminEntry=await request('/login',{headers:{Cookie:'zhouzhi_member='+'e'.repeat(64)}});
 assert.equal(adminEntry.status,418);assert.match(adminEntry.headers['set-cookie'][0],/zhouzhi_member=;.*Max-Age=0/);
 const state=await request('/api/bootstrap',{headers:{Cookie:a}});assert.equal(state.status,200);assert.deepEqual(JSON.parse(state.text),{role:'member',username:'zhouzhi01',cookiesForwarded:false});
 assert.equal((await request('/api/admin/members',{headers:{Cookie:a}})).status,403);
 assert.equal((await request('/api/engine/provider',{headers:{Cookie:a}})).status,403);
 assert.equal((await request('/api/bootstrap',{headers:{Cookie:a,'X-Zhouzhi-Installation':device}})).status,401);
 const token=a.split('; ').find(v=>v.startsWith('zhouzhi_member='));assert.equal((await request('/api/bootstrap',{headers:{Cookie:token}})).status,401);
 assert.equal((await request('/api/bootstrap',{headers:{Cookie:a,Origin:'https://evil.example'}})).status,403);
 const created=await request('/api/preview/sessions',{method:'POST',headers:{Cookie:a,Origin:origin,'X-Tongzhou-Client':'workspace','Content-Type':'application/json'},body:JSON.stringify({name:'isolated browser test'})});assert.equal(created.status,200);
 assert.equal(JSON.parse((await request('/api/preview/state',{headers:{Cookie:b}})).text).sessions.length,0);
 assert.equal((await request('/member/activate',{headers:{Cookie:a}})).status,403);
 assert.equal((await request('/member/login',{method:'POST',headers:{Origin:origin,'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({username:'zhouzhi01',password}).toString()})).status,403);
 assert.equal((await request('/member/logout',{method:'POST',headers:{Cookie:a}})).status,403);
 assert.equal((await request('/member/logout',{method:'POST',headers:{Cookie:a,Origin:origin}})).status,303);
 assert.equal((await request('/api/bootstrap',{headers:{Cookie:a}})).status,401);
 assert.deepEqual(r.data.users,usersBefore);
});
test('admin entry exposes an ordinary-account link only when configured; desktop login page is preserved',async t=>{
 const origin='https://admin.example',app=express();
 app.use(createAccessGuard({origin,passwordHash:await hashPassword(password),sessionSecret:'a'.repeat(64),memberLogin:true}));
 const server=app.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>{server.closeAllConnections();server.close();});
 const response=await raw('http://127.0.0.1:'+server.address().port,'/login',{headers:{Host:'admin.example'}});
 assert.match(response.text,/普通账号登录/);assert.match(response.text,/href="\/member\/login"/);
 assert.match(memberPage(false),/id="open-password"/);assert.match(browserMemberPage(),/\.login-options\{display:none\}/);
});
