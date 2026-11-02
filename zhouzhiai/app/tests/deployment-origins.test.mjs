import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import http from 'node:http';
import {once} from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';
import {createAccessGuard,hashPassword} from '../server/access.mjs';
import {deploymentOrigins} from '../server/deployment-origins.mjs';
import {installMemberGateway} from '../server/member-gateway.mjs';
import {MemberRegistry} from '../server/member-registry.mjs';
import {MemberPool} from '../server/member-pool.mjs';
const require=createRequire(import.meta.url),{selectEndpoint,probe}=require('../member-client/endpoint.cjs'),{installationIdentity}=require('../member-client/installation.cjs');
const primary='http://public.example:18443',lan='http://192.168.10.164:18443';
const raw=(port,p,{host=new URL(primary).host,headers={},method='GET',body}={})=>new Promise((resolve,reject)=>{
 const req=http.request({host:'127.0.0.1',port,path:p,method,headers:{Host:host,...headers}},res=>{let text='';res.setEncoding('utf8');res.on('data',v=>text+=v);res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,text}));});req.on('error',reject);req.end(body);
});
test('内外网入口分别校验Host和Origin，不接受其他端口、协议或陌生主机',async()=>{
 assert.throws(()=>deploymentOrigins(primary,'https://192.168.10.164:18443'));
 assert.throws(()=>deploymentOrigins(primary,'http://192.168.10.164:18444'));
 assert.throws(()=>deploymentOrigins('',lan));
 const password='synthetic-password-123',app=express();
 app.use(createAccessGuard({origin:primary,additionalOrigins:lan,passwordHash:await hashPassword(password),sessionSecret:'a'.repeat(64),username:'admin',allowHttpTest:true,httpTestAllowAnyIP:true}));app.use((_req,res)=>res.json({ok:true}));
 const server=app.listen(0,'127.0.0.1');await once(server,'listening');const port=server.address().port;
 try{for(const origin of[primary,lan]){
  const host=new URL(origin).host;
  const logged=await raw(port,'/login',{host,method:'POST',headers:{Origin:origin,'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({username:'admin',password}).toString()});
  assert.equal(logged.status,303);const cookie=logged.headers['set-cookie'][0].split(';')[0];
  assert.equal((await raw(port,'/api/bootstrap',{host,headers:{Cookie:cookie}})).status,200);
  assert.equal((await raw(port,'/api/write',{host,method:'POST',headers:{Cookie:cookie,Origin:origin===primary?lan:primary}})).status,403);
 }
 assert.equal((await raw(port,'/login',{host:'untrusted.example:18443'})).status,403);
 }finally{server.closeAllConnections();await new Promise(r=>server.close(r));}
});
test('普通账号在两个入口登录共用激活状态，成员进程不继承网关来源配置',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'zhouzhi-dual-member-')),registry=new MemberRegistry(path.join(dir,'private/members.json'));
 const password='synthetic-password-123',accounts=registry.provision(10,password),device='b'.repeat(64);registry.activate(accounts[0].username,accounts[0].activationCode,device);
 const root=path.resolve(import.meta.dirname,'..'),pool=new MemberPool({root,data:dir,env:{...process.env,TONGZHOU_NO_AUTO_CONNECT:'1',TONGZHOU_ADDITIONAL_ORIGINS:lan,TONGZHOU_PUBLIC_ORIGIN:primary,ZHOUZHI_MEMBRANE_DATA:path.join(root,'tests/fixtures/membrane')}}),app=express();
 installMemberGateway(app,{root,data:dir,origin:primary,additionalOrigins:lan,registry,pool});app.use((_q,r)=>r.json({adminOnly:true}));
 const server=app.listen(0,'127.0.0.1');await once(server,'listening');const port=server.address().port;
 try{for(const origin of[lan,primary]){
  const host=new URL(origin).host,headers={'X-Zhouzhi-Installation':device,Origin:origin,'Content-Type':'application/x-www-form-urlencoded'};
  const logged=await raw(port,'/member/login',{host,headers,method:'POST',body:new URLSearchParams({username:accounts[0].username,password}).toString()});assert.equal(logged.status,303);
  const cookie=logged.headers['set-cookie'][0].split(';')[0],boot=await raw(port,'/api/bootstrap',{host,headers:{'X-Zhouzhi-Installation':device,Cookie:cookie}});assert.equal(boot.status,200);assert.equal(JSON.parse(boot.text).role,'member');
  assert.equal((await raw(port,'/member/login',{host,headers:{...headers,Origin:origin===lan?primary:lan},method:'POST',body:'username=x&password=x'})).status,403);
 }
 assert.equal(registry.data.users[0].activationHash,null);assert.ok(registry.data.users[0].activatedAt);
 }finally{pool.close();server.closeAllConnections();await new Promise(r=>server.close(r));fs.rmSync(dir,{recursive:true,force:true});}
});
test('客户端先验证内网标记，内网不可达或标记不符才选择公网，不发送凭据',async()=>{
 const marker='/.well-known/zhouzhi-network-check/synthetic',expectedBody='synthetic-server',seen=[];
 let validLocal=true;
 const make=()=>http.createServer((req,res)=>{seen.push(req.headers);res.end(validLocal||req.headers.host===new URL(publicOrigin).host?expectedBody:'wrong-server');});
 let publicOrigin='';const local=make().listen(0,'127.0.0.1');await once(local,'listening');const outside=make().listen(0,'127.0.0.1');await once(outside,'listening');publicOrigin='http://127.0.0.1:'+outside.address().port;
 const localOrigin='http://127.0.0.1:'+local.address().port,config={origins:[localOrigin,publicOrigin],checkPath:marker,expectedBody};
 try{
  assert.equal(await selectEndpoint(config),localOrigin);validLocal=false;assert.equal(await selectEndpoint(config),publicOrigin);
  assert.ok(seen.every(h=>!h.cookie&&!h.authorization&&!h['x-zhouzhi-installation']));
  await assert.rejects(selectEndpoint(config,{probeServer:async()=>false}),/无法连接/);
  assert.equal(await probe(localOrigin,{checkPath:marker,expectedBody:'incorrect'}),false);
 }finally{local.closeAllConnections();outside.closeAllConnections();await Promise.all([new Promise(r=>local.close(r)),new Promise(r=>outside.close(r))]);}
});
test('新客户端只读继承同机加密激活标识，两个客户端目录独立且不静默重置损坏授权',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'zhouzhi-identity-')),legacy=path.join(root,'legacy'),next=path.join(root,'new');fs.mkdirSync(legacy);
 const storage={encryptString:v=>Buffer.from('encrypted:'+v),decryptString:b=>{const s=b.toString();if(!s.startsWith('encrypted:'))throw Error('bad ciphertext');return s.slice(10);}};
 const identity=installationIdentity(legacy,storage);fs.writeFileSync(path.join(legacy,'remembered-login.enc'),'synthetic ciphertext');
 const bytes=fs.readFileSync(path.join(legacy,'installation.enc'));
 assert.equal(installationIdentity(next,storage,{legacyDirectory:legacy}),identity);assert.equal(installationIdentity(next,storage),identity);assert.deepEqual(fs.readFileSync(path.join(legacy,'installation.enc')),bytes);
 assert.notEqual(path.join(legacy,'installation.enc'),path.join(next,'installation.enc'));
 fs.writeFileSync(path.join(next,'installation.enc'),'corrupt');assert.throws(()=>installationIdentity(next,storage,{legacyDirectory:legacy}));assert.equal(fs.readFileSync(path.join(next,'installation.enc'),'utf8'),'corrupt');fs.rmSync(root,{recursive:true,force:true});
});
test('公网优先时只探测公网，公网不可用再回退内网，两个入口分别使用配置的等待时间',async()=>{
 const config={origins:[primary,lan],timeoutsMs:[6000,1200],checkPath:'/.well-known/zhouzhi-network-check/synthetic',expectedBody:'synthetic-server'},seen=[];
 assert.equal(await selectEndpoint(config,{probeServer:async(origin,_config,timeout)=>{seen.push([origin,timeout]);return true;}}),primary);assert.deepEqual(seen,[[primary,6000]]);
 seen.length=0;assert.equal(await selectEndpoint(config,{probeServer:async(origin,_config,timeout)=>{seen.push([origin,timeout]);return origin===lan;}}),lan);assert.deepEqual(seen,[[primary,6000],[lan,1200]]);
});
