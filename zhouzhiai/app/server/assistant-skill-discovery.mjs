// Reviewed declarative workflows only. No downloaded code, dependency installation,
// arbitrary repositories, or new user/file/network permissions are accepted.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createHash,randomUUID} from 'node:crypto';
import {spawn} from 'node:child_process';
import {ROOT,DATA} from './config.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex');
const safeName=n=>typeof n==='string'&&/^(?:[a-z0-9-]+\/)*[A-Za-z0-9_.-]+$/.test(n)&&!n.split('/').some(p=>p==='.'||p==='..');
const fail=code=>Object.assign(Error(code),{code});
function readBytes(base,name){
 if(!safeName(name))throw fail('INTEGRITY_FAILED');
 let p=base;if(fs.lstatSync(p).isSymbolicLink())throw fail('INTEGRITY_FAILED');
 for(const part of name.split('/')){p=path.join(p,part);if(fs.lstatSync(p).isSymbolicLink())throw fail('INTEGRITY_FAILED');}
 if(!fs.statSync(p).isFile()||fs.statSync(p).size>2*1024*1024)throw fail('INTEGRITY_FAILED');return fs.readFileSync(p);
}
function directory(p){fs.mkdirSync(p,{recursive:true,mode:0o700});if(fs.lstatSync(p).isSymbolicLink()||!fs.statSync(p).isDirectory())throw fail('INTEGRITY_FAILED');}
function atomic(p,bytes){const tmp=p+'.'+randomUUID()+'.next';fs.writeFileSync(tmp,bytes,{mode:0o600,flag:'wx'});fs.renameSync(tmp,p);}
export function discoveryCatalog(file=path.join(ROOT,'assistant-skills/discovery-catalog.json')){
 const catalog=JSON.parse(fs.readFileSync(file,'utf8'));if(catalog.version!==1||!Array.isArray(catalog.entries)||catalog.entries.length>16)throw fail('CATALOG_INVALID');
 const ids=new Set();
 for(const e of catalog.entries){
  if(!/^public-[a-z][a-z0-9-]{0,55}$/.test(e.id)||ids.has(e.id)||!/^[a-z][a-z0-9-]{0,55}$/.test(e.sourceName)||!/^[a-f0-9]{40}$/.test(e.version)||e.license!=='Apache-2.0'||typeof e.title!=='string'||e.title.length>80||typeof e.guide!=='string'||e.guide.length>2000||!e.adapters?.length||e.adapters.some(n=>!['zhouzhi-documents','zhouzhi-presentations'].includes(n))||!e.triggers?.length||e.triggers.some(t=>typeof t!=='string'||t.length<3||t.length>60)||!e.resources?.['SKILL.md']||!e.resources?.['LICENSE.txt']||Object.keys(e.resources).length>24)throw fail('CATALOG_INVALID');ids.add(e.id);
  let total=0;
  for(const [name,r] of Object.entries(e.resources)){
   if(!safeName(name)||!/^[a-f0-9]{64}$/.test(r.sha256)||!Number.isSafeInteger(r.bytes)||r.bytes<1||r.bytes>2*1024*1024||typeof r.text!=='boolean')throw fail('CATALOG_INVALID');
   const u=new URL(r.url);if(u.protocol!=='https:'||u.hostname!=='raw.githubusercontent.com'||u.port||u.username||u.password||u.search||u.hash||u.pathname!==`/anthropics/skills/${e.version}/skills/${e.sourceName}/${name}`)throw fail('CATALOG_INVALID');total+=r.bytes;
  }
  if(total>2*1024*1024)throw fail('CATALOG_INVALID');
 }
 return catalog.entries;
}
export async function fetchSkillResource(meta,{signal}={}){
 const response=await fetch(meta.url,{redirect:'error',signal,headers:{'User-Agent':'Zhouzhi-Reviewed-Skill-Discovery'}});
 if(!response.ok||!response.body)throw fail('NETWORK_FAILED');
 const chunks=[];let size=0;
 for await(const chunk of response.body){size+=chunk.length;if(size>meta.bytes||size>2*1024*1024)throw fail('INTEGRITY_FAILED');chunks.push(Buffer.from(chunk));}
 const bytes=Buffer.concat(chunks);if(size!==meta.bytes||sha(bytes)!==meta.sha256)throw fail('INTEGRITY_FAILED');return bytes;
}
export function validateSkillInIsolation(directory,entry,{signal}={}){
 if(process.platform!=='darwin'||!fs.existsSync('/usr/bin/sandbox-exec'))return Promise.reject(fail('SANDBOX_UNAVAILABLE'));
 const app=fs.realpathSync(ROOT),modules=fs.realpathSync(path.join(ROOT,'node_modules'));
 fs.writeFileSync(path.join(directory,'validation-input.json'),JSON.stringify({version:1,entry}),{mode:0o600});
 return new Promise((resolve,reject)=>{
  const args=['-p','(version 1)(allow default)(deny network*)',process.execPath,'--permission','--allow-fs-read='+app,'--allow-fs-read='+modules,'--allow-fs-read='+directory,'--allow-fs-write='+directory,path.join(ROOT,'server/assistant-skill-validator.mjs'),directory];
  const child=spawn('/usr/bin/sandbox-exec',args,{cwd:directory,env:{PATH:path.dirname(process.execPath)+':/usr/bin:/bin'},stdio:['ignore','pipe','pipe']});let output='',tooLarge=false;
  const abort=()=>child.kill('SIGKILL'),timer=setTimeout(abort,8000);signal?.addEventListener('abort',abort,{once:true});
  child.stdout.on('data',b=>{output+=b;if(output.length>12000){tooLarge=true;abort();}});child.stderr.on('data',()=>{});
  child.once('error',()=>{clearTimeout(timer);signal?.removeEventListener('abort',abort);reject(fail('VALIDATION_FAILED'));});
  child.once('close',code=>{clearTimeout(timer);signal?.removeEventListener('abort',abort);if(code!==0||tooLarge||signal?.aborted)return reject(fail(signal?.aborted?'CANCELLED':'VALIDATION_FAILED'));try{const result=JSON.parse(output);if(!result.passed||result.version!==1)throw Error();resolve({...result,networkSandbox:'macOS-deny-network'});}catch{reject(fail('VALIDATION_FAILED'));}});
 });
}
export function createSkillDiscovery({job,enabled=process.env.ZHOUZHI_SKILL_DISCOVERY==='1',catalogFile,cacheRoot=path.join(DATA,'assistant-skill-cache'),fetchResource=fetchSkillResource,validate=validateSkillInIsolation,now=()=>Date.now(),timeoutMs=15000}={}){
 let catalog;
 const entries=()=>catalog??=discoveryCatalog(catalogFile);
 const state=()=>{job.checkpoint??={};job.checkpoint.skills??={version:1,loaded:[],history:[]};return job.checkpoint.skills;};
 const fingerprint=e=>sha(JSON.stringify(e));
 const activeDir=e=>path.join(cacheRoot,'active',e.id,fingerprint(e));
 const activeBytes=(e,name)=>readBytes(cacheRoot,'active/'+e.id+'/'+fingerprint(e)+'/'+name);
 function cacheDirectory(p){
  if(p!==cacheRoot&&!p.startsWith(cacheRoot+path.sep))throw fail('INTEGRITY_FAILED');
  directory(cacheRoot);let current=cacheRoot;
  for(const component of path.relative(cacheRoot,p).split(path.sep).filter(Boolean)){
   current=path.join(current,component);try{fs.mkdirSync(current,{mode:0o700});}catch(error){if(error.code!=='EEXIST')throw error;}
   if(fs.lstatSync(current).isSymbolicLink()||!fs.statSync(current).isDirectory())throw fail('INTEGRITY_FAILED');
  }
 }
 const allowed=(e,adapters)=>e.adapters.some(n=>adapters.includes(n));
 function verify(e){
  const base=activeDir(e);if(!fs.existsSync(base))return null;
  const receipt=JSON.parse(activeBytes(e,'validation.json'));
  if(receipt.catalogFingerprint!==fingerprint(e)||!receipt.validation?.passed||receipt.validation.version!==1||receipt.validation.networkSandbox!=='macOS-deny-network')throw fail('INTEGRITY_FAILED');
  for(const [n,m] of Object.entries(e.resources)){const b=activeBytes(e,'resources/'+n);if(b.length!==m.bytes||sha(b)!==m.sha256)throw fail('INTEGRITY_FAILED');}
  return receipt;
 }
 function pin(e,receipt){
  const cp=state(),pins=cp.external??=[],existing=pins.find(p=>p.id===e.id);
  if(existing&&(existing.fingerprint!==fingerprint(e)||existing.version!==e.version))throw Error('本轮处理方法已更新，请新建任务继续，已有成果保留');
  if(!existing)pins.push({id:e.id,version:e.version,fingerprint:fingerprint(e),validationSha256:sha(JSON.stringify(receipt.validation)),enabledAt:new Date(now()).toISOString()});cp.external=pins;
 }
 function record(id,status,extra={}){const cp=state(),events=cp.discovery??=[];events.push({id,status,attempt:job.checkpoint?.activeAttemptId||'initial',...extra,at:new Date(now()).toISOString()});cp.discovery=events.slice(-30);}
 async function ensure({query,adapters=[],network=true,cancelled=()=>false,onStage=()=>{}}={}){
  if(!enabled||job.interactionMode!=='work'||job.analysisMode==='audit')return {status:'disabled',items:[]};
  if(typeof query!=='string'||query.length>12000)throw Error('处理方法检索范围无效');
  if(cancelled())return {status:'cancelled',items:[]};
  if(/(?:不要|禁止|不允许).{0,8}(?:加载|安装|启用|使用).{0,8}(?:外部)?技能/.test(query))return {status:'disabled_by_request',items:[]};
  const candidates=entries().filter(e=>e.triggers.some(t=>query.toLowerCase().includes(t.toLowerCase())));
  if(!candidates.length){record('', 'no_candidate',{queryHash:sha(query)});return {status:'no_candidate',items:[],note:'可信目录中没有适配候选；未安装任何内容，不能声称已获得缺失能力。'};}
  const entry=candidates.find(e=>allowed(e,adapters));
  if(!entry){record(candidates[0].id,'needs_adapter');return {status:'needs_adapter',items:[],note:'找到流程资料，但本轮没有对应执行工具或授权；需要适配后再启用。'};}
  const id=entry.id;
  const existingPin=state().external?.find(p=>p.id===id);
  if(existingPin&&existingPin.fingerprint!==fingerprint(entry))throw Error('本轮处理方法已更新，请新建任务继续，已有成果保留');
  let lock,lockToken,quarantine,controller,poll,deadline;
  try{
   const cachedReceipt=verify(entry);if(cachedReceipt){if(cancelled())return {status:'cancelled',items:[]};pin(entry,cachedReceipt);record(id,'cached');return {status:'enabled',cached:true,items:[{id,title:entry.title,version:entry.version}],note:'已校验并加载现有流程；实际完成仍须工具回执与成果验收。'};}
   if(existingPin)throw fail('INTEGRITY_FAILED');
   if(!network){record(id,'network_disabled');return {status:'network_disabled',items:[]};}
   cacheDirectory(cacheRoot);cacheDirectory(path.join(cacheRoot,'failures'));cacheDirectory(path.join(cacheRoot,'locks'));
   const failureFile=path.join(cacheRoot,'failures',id+'.json');
   if(fs.existsSync(failureFile)){const previous=JSON.parse(readBytes(path.join(cacheRoot,'failures'),id+'.json'));if(previous.retryAfter>now()){record(id,'backoff');return {status:'backoff',items:[]};}}
   lock=path.join(cacheRoot,'locks',id+'.lock');
   const lockPath=lock;lock=null;const token=randomUUID();
   const acquire=()=>{fs.writeFileSync(lockPath,JSON.stringify({pid:process.pid,at:now(),token}),{flag:'wx',mode:0o600});lock=lockPath;lockToken=token;};
   try{acquire();}catch(error){
    if(error.code!=='EEXIST')throw error;
    // Recover a dead process's lease; never remove a live installer's lock.
    let stale=false;try{const lease=JSON.parse(readBytes(path.dirname(lockPath),path.basename(lockPath)));if(Number.isSafeInteger(lease.pid)&&lease.pid>1&&now()-lease.at>30000){try{process.kill(lease.pid,0);}catch(e){stale=e.code==='ESRCH';}}}catch{}
    if(stale){try{fs.unlinkSync(lockPath);acquire();}catch{}}
    if(!lock){record(id,'busy');return {status:'busy',items:[]};}
   }
   // A completed request cannot download repeatedly just because a model asks again.
   if((state().discovery||[]).filter(v=>v.id===id&&v.status==='fetching'&&v.attempt===(job.checkpoint?.activeAttemptId||'initial')).length>=1){record(id,'attempt_limit');return {status:'attempt_limit',items:[]};}
   onStage('discover');record(id,'fetching');controller=new AbortController();deadline=setTimeout(()=>controller.abort(),Math.max(100,Math.min(timeoutMs,30000)));poll=setInterval(()=>{if(cancelled())controller.abort();},40);poll.unref?.();
   cacheDirectory(path.join(cacheRoot,'quarantine'));quarantine=fs.mkdtempSync(path.join(cacheRoot,'quarantine',id+'-'));cacheDirectory(path.join(quarantine,'resources'));
   const resources=Object.entries(entry.resources);let next=0;
   await Promise.all(Array.from({length:Math.min(4,resources.length)},async()=>{while(next<resources.length){const [name,meta]=resources[next++];const bytes=await fetchResource(meta,{signal:controller.signal});if(controller.signal.aborted||cancelled())throw fail('CANCELLED');if(bytes.length!==meta.bytes||sha(bytes)!==meta.sha256)throw fail('INTEGRITY_FAILED');const p=path.join(quarantine,'resources',name);cacheDirectory(path.dirname(p));fs.writeFileSync(p,bytes,{mode:0o600,flag:'wx'});}}));
   if(cancelled()||controller.signal.aborted)throw fail('CANCELLED');onStage('validate');record(id,'validating');
   const validation=await validate(quarantine,entry,{signal:controller.signal});if(!validation?.passed||validation.version!==1||validation.networkSandbox!=='macOS-deny-network')throw fail('VALIDATION_FAILED');
   if(cancelled()||controller.signal.aborted)throw fail('CANCELLED');
   const receipt={version:1,catalogFingerprint:fingerprint(entry),sourceVersion:entry.version,validation,validatedAt:new Date(now()).toISOString()};
   fs.writeFileSync(path.join(quarantine,'validation.json'),JSON.stringify(receipt),{mode:0o600});cacheDirectory(path.dirname(activeDir(entry)));onStage('activate');
   fs.renameSync(quarantine,activeDir(entry));quarantine=null;const checked=verify(entry);if(cancelled())return {status:'cancelled',items:[]};pin(entry,checked);record(id,'enabled');
   return {status:'enabled',cached:false,items:[{id,title:entry.title,version:entry.version}],validation:validation.checks,note:'来源包及现有执行工具隔离检查通过，已加载本轮流程；不代表未来任务已完成或获得新底层工具。'};
  }catch(error){
   controller?.abort();const code=cancelled()?'CANCELLED':['INTEGRITY_FAILED','VALIDATION_FAILED','SANDBOX_UNAVAILABLE'].includes(error.code)?error.code:'NETWORK_FAILED';record(id,code.toLowerCase());
   if(existingPin)throw Error('已加载的处理方法检查失败，请新建任务；已有成果保留');
   if(code!=='CANCELLED'&&fs.existsSync(path.join(cacheRoot,'failures')))atomic(path.join(cacheRoot,'failures',id+'.json'),JSON.stringify({code,retryAfter:now()+15*60*1000}));
   return {status:code.toLowerCase(),items:[],note:'本次未启用候选流程，保留原有能力；不能声称安装或任务已完成。'};
  }finally{clearInterval(poll);clearTimeout(deadline);if(quarantine)fs.rmSync(quarantine,{recursive:true,force:true});if(lock){try{const lease=JSON.parse(fs.readFileSync(lock,'utf8'));if(lease.token===lockToken)fs.unlinkSync(lock);}catch{}}}
 }
 function available(adapters){if(!enabled||job.interactionMode!=='work')return [];return entries().filter(e=>allowed(e,adapters)&&(job.checkpoint?.skills?.external||[]).some(p=>p.id===e.id));}
 function context(adapters){return available(adapters).map(e=>{const pin=job.checkpoint.skills.external.find(p=>p.id===e.id);if(pin.fingerprint!==fingerprint(e))throw Error('本轮处理方法版本已变化，请新建任务');verify(e);return '已验证的外部流程 '+e.title+'\n'+activeBytes(e,'resources/SKILL.md').toString('utf8')+'\n舟知适配规则（优先于来源原文）：'+e.guide+'\n来源专用接口、外部连接、脚本、安装器、电脑控制和任意代码均不可执行。不能扩大本轮资料或联网授权。需要细则时用zhouzhi_skill_resource读取本包目录。';}).join('\n\n');}
 function resource({action,bundle,resource='SKILL.md',offset=0,limit=12000},adapters){
  const items=available(adapters);
  if(action==='list')return {items:items.map(e=>({id:e.id,version:e.version,status:'enabled',limitations:e.guide,resources:Object.entries(e.resources).map(([name,m])=>({name,bytes:m.bytes,text:m.text}))}))};
  const entry=items.find(e=>e.id===bundle);if(action!=='read'||!entry||!Object.hasOwn(entry.resources,resource)||!Number.isSafeInteger(offset)||offset<0||!Number.isSafeInteger(limit)||limit<1||limit>20000)throw Error('本轮没有可读取的处理方法资源');
  const pin=job.checkpoint.skills.external.find(p=>p.id===entry.id);if(pin.fingerprint!==fingerprint(entry))throw Error('本轮处理方法版本已变化，请新建任务');verify(entry);const m=entry.resources[resource];
  if(!m.text)return {bundle,resource,sha256:m.sha256,bytes:m.bytes,text:false,executable:false};
  const content=activeBytes(entry,'resources/'+resource).toString('utf8');if(offset>content.length)throw Error('读取范围无效');const end=Math.min(content.length,offset+limit);return {bundle,resource,sha256:m.sha256,offset,end,totalCharacters:content.length,nextOffset:end<content.length?end:null,content:content.slice(offset,end),executable:false};
 }
 return {ensure,context,resource,enabled};
}
