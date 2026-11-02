import test from'node:test';import assert from'node:assert/strict';import fs from'node:fs';import os from'node:os';import path from'node:path';import{randomBytes}from'node:crypto';
import{createCadService}from'../server/autocad/service.mjs';import{validateRequest,lispString,parseInspection}from'../server/autocad/protocol.mjs';import{drawingScript}from'../server/autocad/script.mjs';
const body={action:'inspect',format:'dwg',data:Buffer.from('AC1032synthetic fixture').toString('base64')},scope='a'.repeat(64),other='b'.repeat(64);
async function fixture(t,options={}){const root=fs.mkdtempSync(path.join(os.tmpdir(),'zhouzhi-cad-test-')),token=randomBytes(32).toString('hex'),service=createCadService({root,token,...options});await new Promise(r=>service.server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+service.server.address().port;const call=async(url,opts={})=>{const r=await fetch(origin+url,{...opts,headers:{Authorization:'Bearer '+token,'X-Zhouzhi-CAD-Scope':scope,...opts.headers}});return{status:r.status,value:await r.json()};};t.after(()=>{service.close();fs.rmSync(root,{recursive:true,force:true});});return{root,token,service,origin,call};}
async function until(fn){for(let i=0;i<100;i++){if(await fn())return;await new Promise(r=>setImmediate(r));}assert.fail('Expected CAD job state');}
test('拒绝任意脚本、路径、伪装图纸及重复编辑对象，文字不能注入命令',()=>{
 for(const input of[{...body,script:'SHELL'},{...body,path:'/secret'},{...body,data:Buffer.from('not a drawing').toString('base64')},{...body,action:'shell'},{...body,action:'replace_text',edits:[{handle:'../../file',expected:'old',replacement:'new'}]},{...body,action:'replace_text',edits:[{handle:'ABC',expected:'old',replacement:'new'},{handle:'abc',expected:'old',replacement:'new'}]}])assert.throws(()=>validateRequest(input));
 assert.equal(validateRequest(body).format,'dwg');const quoted=lispString('中文") (command "QUIT")');assert.ok([...quoted].every(c=>c.charCodeAt(0)<128));assert.match(quoted,/\(chr 20013\)/);assert.match(quoted,/\\"/);
 const script=drawingScript({directory:'/private/tmp/job',edits:[{handle:'ABC',expected:'old',replacement:'中文'}]});assert.ok([...script].every(c=>c.charCodeAt(0)<128));assert.ok(script.indexOf('zz-valid nil')<script.indexOf('(entmod'));
});
test('认证、浏览器来源和工作区隔离，不能下载内部日志或越权任务',async t=>{
 const f=await fixture(t,{execute:async()=>({artifacts:{}})});assert.equal((await fetch(f.origin+'/v1/health')).status,401);assert.equal((await f.call('/v1/health',{headers:{Origin:'https://unexpected.test'}})).status,401);
 const a=await f.call('/v1/jobs',{method:'POST',body:JSON.stringify(body)});assert.equal(a.status,202);assert.equal((await f.call('/v1/jobs/'+a.value.id,{headers:{'X-Zhouzhi-CAD-Scope':other}})).status,404);assert.equal((await f.call('/v1/jobs/'+a.value.id+'/artifacts/native.log')).status,404);
});
test('同内容幂等复用、串行执行，重启不重放未完成的修改',async t=>{
 const pending=[];let concurrent=0,max=0;const f=await fixture(t,{execute:async()=>{concurrent++;max=Math.max(max,concurrent);await new Promise(r=>pending.push(r));concurrent--;return{artifacts:{}};}});
 const a=await f.call('/v1/jobs',{method:'POST',body:JSON.stringify(body)});await until(()=>pending.length===1);assert.equal((await f.call('/v1/jobs',{method:'POST',body:JSON.stringify(body)})).value.id,a.value.id);
 const b=await f.call('/v1/jobs',{method:'POST',body:JSON.stringify({...body,requestId:'another'})});assert.notEqual(b.value.id,a.value.id);assert.equal((await f.call('/v1/jobs/'+b.value.id)).value.status,'queued');pending[0]();await until(()=>pending.length===2);assert.equal(max,1);pending[1]();await until(async()=>((await f.call('/v1/jobs/'+b.value.id)).value.status==='completed'));
 assert.equal((await f.call('/v1/jobs',{method:'POST',body:JSON.stringify(body)})).value.id,a.value.id);
 const file=f.root+'/'+a.value.id+'/state.json',state=JSON.parse(fs.readFileSync(file));state.status='running';fs.writeFileSync(file,JSON.stringify(state));const restarted=createCadService({root:f.root,token:f.token,execute:async()=>{throw Error('must not replay');}});assert.equal(JSON.parse(fs.readFileSync(file)).errorCode,'CAD_INTERRUPTED');restarted.close();
});
test('取消所属任务，外盘离线拒绝新任务且不创建回退目录',async t=>{
 let finish,valid=true;const f=await fixture(t,{storageReady:()=>{if(!valid)throw Error('disk offline');},execute:async(_d,_r,{signal})=>{await new Promise((resolve,reject)=>{finish=resolve;signal.addEventListener('abort',()=>reject(Error('cancelled')),{once:true});});return{artifacts:{}};}});
 const a=await f.call('/v1/jobs',{method:'POST',body:JSON.stringify(body)});await until(()=>!!finish);assert.equal((await f.call('/v1/jobs/'+a.value.id,{method:'DELETE'})).value.status,'cancelled');valid=false;const count=fs.readdirSync(f.root).length;assert.equal((await f.call('/v1/jobs',{method:'POST',body:JSON.stringify({...body,requestId:'disk-off'})})).status,500);assert.equal(fs.readdirSync(f.root).length,count);
});
test('拒绝不完整结果，保留外部参照与读取上限说明，不把图元数量当作设备量',()=>{
 const rows=[{kind:'drawing',entityCount:50001,units:4},{kind:'layer',name:'设备层'},{kind:'block',name:'XREF',external:true},{kind:'entity',handle:'AB',text:'泵 P-101'},{kind:'complete',truncated:true}].map(JSON.stringify).join('\n');const r=parseInspection(rows);assert.equal(r.stats.entities,50001);assert.equal(r.text,'泵 P-101');assert.equal(r.truncated,true);assert.equal(r.notes.length,3);assert.throws(()=>parseInspection('{"kind":"drawing"}'));assert.throws(()=>parseInspection('{"error":"CAD_EDIT_CONFLICT"}'),{code:'CAD_EDIT_CONFLICT'});
});
