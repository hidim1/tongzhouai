import test from 'node:test';import assert from 'node:assert/strict';
import fs from 'node:fs';import path from 'node:path';import os from 'node:os';
import express from 'express';import {once} from 'node:events';
import {MemberRegistry} from '../server/member-registry.mjs';
import {installMemberGateway} from '../server/member-gateway.mjs';
const password='isolated-test-password-only',deviceA='a'.repeat(64),deviceB='b'.repeat(64);
function fixture(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'zhouzhi-no-activation-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const registry=new MemberRegistry(path.join(dir,'private/members.json'));
 const accounts=registry.provision(10,password),extra=registry.addMember('zhouzhics',password);
 return{dir,registry,accounts,extra};
}
test('only explicitly selected test account becomes activation-free; password, disabled and device-session checks remain',t=>{
 const {registry:r,accounts,extra}=fixture(t);
 r.activate(accounts[0].username,accounts[0].activationCode,deviceA);
 const regular=r.login(accounts[0].username,password,deviceA);
 r.activate('zhouzhics',extra.activationCode,deviceA);const old=r.login('zhouzhics',password,deviceA);
 const before=structuredClone(r.data.users),originalPassword=r.data.users.at(-1).passwordHash;
 assert.throws(()=>r.disableTestActivation('zhouzhi01'),/仅允许/);
 r.disableTestActivation('zhouzhics');
 assert.deepEqual(r.data.users.slice(0,10),before.slice(0,10));assert.ok(r.authenticate(regular,deviceA));
 const user=r.data.users.at(-1);assert.equal(user.passwordHash,originalPassword);
 assert.equal(user.activationRequired,false);assert.equal(user.activatedAt,null);assert.equal(user.installationHash,null);assert.equal(user.activationHash,null);
 assert.equal(r.authenticate(old,deviceA),null);
 assert.throws(()=>r.login('zhouzhi02',password,deviceA),/尚未激活/);
 assert.throws(()=>r.login('zhouzhi01',password,deviceB),/不匹配/);
 assert.throws(()=>r.login('zhouzhics','wrong-password',deviceA),/不正确/);
 assert.throws(()=>r.login('zhouzhics',password,''),/安装版/);
 assert.throws(()=>r.activate('zhouzhics',extra.activationCode,deviceA),/无需激活/);
 const a=r.login('zhouzhics',password,deviceA),b=r.login('zhouzhics',password,deviceB);
 assert.equal(r.authenticate(a,deviceA).username,'zhouzhics');assert.equal(r.authenticate(b,deviceB).username,'zhouzhics');
 assert.equal(r.authenticate(a,deviceB),null);assert.equal(r.authenticate(b,deviceA),null);
 user.disabled=true;assert.equal(r.authenticate(a,deviceA),null);assert.throws(()=>r.login('zhouzhics',password,deviceA),/不正确/);
 user.disabled=false;r.resetActivation('zhouzhics',extra.activationCode);
 assert.equal(r.data.users.at(-1).activationRequired,true);
 assert.throws(()=>r.login('zhouzhics',password,deviceB),/尚未激活/);
 r.activate('zhouzhics',extra.activationCode,deviceB);assert.ok(r.authenticate(r.login('zhouzhics',password,deviceB),deviceB));
 assert.throws(()=>r.login('zhouzhics',password,deviceA),/不匹配/);
});

test('activation exemption and new sessions roll back in memory when atomic persistence fails',t=>{
 const {registry:r}=fixture(t),before=structuredClone(r.data),save=r.save;
 r.save=()=>{throw Error('isolated write failure');};assert.throws(()=>r.disableTestActivation('zhouzhics'),/write failure/);
 assert.deepEqual(r.data,before);r.save=save;r.disableTestActivation('zhouzhics');
 const exempt=structuredClone(r.data);r.save=()=>{throw Error('isolated write failure');};
 assert.throws(()=>r.login('zhouzhics',password,deviceA),/write failure/);assert.deepEqual(r.data,exempt);
});

test('activation-free login still rate limits password guessing and persists session-device isolation',t=>{
 const {registry:r}=fixture(t);r.disableTestActivation('zhouzhics');
 for(let i=0;i<6;i++)assert.throws(()=>r.login('zhouzhics','wrong',deviceA,'test-address'),/不正确/);
 assert.throws(()=>r.login('zhouzhics',password,deviceA,'test-address'),/次数过多/);
 const token=r.login('zhouzhics',password,deviceB,'another-address');
 const restarted=new MemberRegistry(r.file);assert.equal(restarted.authenticate(token,deviceB).username,'zhouzhics');
 assert.equal(restarted.authenticate(token,deviceA),null);
 const unrelated={tokenHash:'d'.repeat(64),userId:r.data.users[0].id,expires:0};r.data.sessions.push(unrelated);
 r.login('zhouzhics',password,deviceA,'third-address');
 assert.deepEqual(r.data.sessions.find(s=>s.tokenHash===unrelated.tokenHash),unrelated);
});

test('real HTTP login skips activation only for the test account and retains password, origin and client gates',async t=>{
 const {registry:r,dir}=fixture(t);r.disableTestActivation('zhouzhics');
 const app=express(),server=app.listen(0,'127.0.0.1');await once(server,'listening');
 t.after(()=>{server.closeAllConnections();server.close();});const origin=`http://127.0.0.1:${server.address().port}`;
 installMemberGateway(app,{root:path.resolve(import.meta.dirname,'..'),data:dir,origin,registry:r,pool:{get(){throw Error('No worker permitted');},close(){}}});
 const login=(username,pw,device,from=origin)=>fetch(origin+'/member/login',{method:'POST',redirect:'manual',headers:{Origin:from,'X-Tongzhou-Client':'workspace','X-Zhouzhi-Installation':device,'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({username,password:pw})});
 assert.equal((await login('zhouzhics','wrong',deviceA)).status,401);
 assert.equal((await login('zhouzhi01',password,deviceA)).status,401);
 assert.equal((await login('zhouzhics',password,deviceA,'http://untrusted.example')).status,403);
 assert.equal((await login('zhouzhics',password,'')).status,403);
 for(const device of [deviceA,deviceB]){
  const response=await login('zhouzhics',password,device);assert.equal(response.status,303);
  assert.equal(response.headers.get('location'),'/');const token=response.headers.get('set-cookie').match(/zhouzhi_member=([^;]+)/)[1];
  assert.equal(r.authenticate(token,device).username,'zhouzhics');
 }
 assert.equal(r.data.users.at(-1).activatedAt,null);assert.equal(r.data.users.at(-1).installationHash,null);
});
