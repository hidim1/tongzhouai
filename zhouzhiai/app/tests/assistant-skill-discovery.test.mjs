import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {createSkillDiscovery,discoveryCatalog,validateSkillInIsolation} from '../server/assistant-skill-discovery.mjs';
import {createSkillRuntime} from '../server/assistant-skills.mjs';import {createAssistantTools} from '../server/assistant-tools.mjs';
const catalog=discoveryCatalog(),upstream=path.resolve(import.meta.dirname,'fixtures/skill-discovery/upstream');
const makeJob=(text='整理项目周报并生成Word')=>({id:'discovery-test',message:text,interactionMode:'work',status:'running',files:[],fileIds:[],deliveryFormats:['docx'],checkpoint:{}});
function setup(t,extra={}){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'zhouzhi-discovery-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));const j=makeJob();let calls=0,validations=0;
 // Match the pinned fixture's repository path; no live credentials or network.
 const fixture=async meta=>{calls++;const relative=new URL(meta.url).pathname.split('/').slice(4).join('/');return fs.readFileSync(path.join(upstream,relative));};
 const validate=async()=>{validations++;return {version:1,passed:true,networkSandbox:'macOS-deny-network',checks:{fixture:true}};};
 const options={job:j,enabled:true,cacheRoot:dir,fetchResource:fixture,validate,...extra};return{j,dir,options,manager:createSkillDiscovery(options),calls:()=>calls,validations:()=>validations};
}
const request={query:'整理项目周报并生成Word',adapters:['zhouzhi-documents'],network:true};
test('only pinned reviewed HTTPS origins, identities, licenses and supported adapters enter the catalog',t=>{
 assert.equal(catalog.length,2);const p=fs.mkdtempSync(path.join(os.tmpdir(),'zhouzhi-catalog-'));t.after(()=>fs.rmSync(p,{recursive:true,force:true}));
 for(const mutation of [e=>e.resources['SKILL.md'].url='http://127.0.0.1/private',e=>e.resources['SKILL.md'].url=e.resources['SKILL.md'].url.replace(e.version,'main'),e=>e.license='unknown',e=>e.adapters=['run-shell'],e=>e.resources['../secret']=e.resources['SKILL.md']]){
  const clone=structuredClone(catalog);mutation(clone[0]);const file=path.join(p,'catalog.json');fs.writeFileSync(file,JSON.stringify({version:1,entries:clone}));assert.throws(()=>discoveryCatalog(file));
 }
});
test('downloads all pinned resources, quarantines, validates and enables once; later use is byte-verified cache',async t=>{
 const s=setup(t);let quarantined=false;const mgr=createSkillDiscovery({...s.options,validate:async(dir)=>{quarantined=dir.includes('/quarantine/');assert.ok(fs.existsSync(path.join(dir,'resources/LICENSE.txt')));return{version:1,passed:true,networkSandbox:'macOS-deny-network'};}});
 const first=await mgr.ensure(request);assert.equal(first.status,'enabled');assert.equal(first.cached,false);assert.ok(quarantined);assert.equal(s.calls(),6);assert.equal(s.j.checkpoint.skills.external.length,1);
 const again=await mgr.ensure({...request,network:false});assert.equal(again.cached,true);assert.equal(s.calls(),6);assert.match(mgr.context(['zhouzhi-documents']),/Internal|internal/);
 const listing=mgr.resource({action:'list'},['zhouzhi-documents']);assert.ok(listing.items[0].resources.some(r=>r.name==='examples/3p-updates.md'));
 const read=mgr.resource({action:'read',bundle:'public-internal-comms',resource:'examples/3p-updates.md',offset:0,limit:40},['zhouzhi-documents']);assert.equal(read.end,40);assert.equal(read.executable,false);
 assert.throws(()=>mgr.resource({action:'read',bundle:'public-internal-comms',resource:'../../secret'},['zhouzhi-documents']));assert.equal(mgr.context([]),'');
});
test('chat, disabled rollout, no candidate and missing tool permissions never install or fetch',async t=>{
 const s=setup(t);assert.equal((await s.manager.ensure({...request,adapters:[]})).status,'needs_adapter');assert.equal(s.calls(),0);
 assert.equal((await s.manager.ensure({...request,query:'生成视频并连接企业微信发送'})).status,'no_candidate');assert.equal((await s.manager.ensure({...request,network:false})).status,'network_disabled');assert.equal(s.calls(),0);
 s.j.interactionMode='chat';assert.equal((await s.manager.ensure(request)).status,'disabled');assert.equal(s.calls(),0);
 s.j.interactionMode='work';assert.equal((await s.manager.ensure({...request,query:'不要加载外部技能，整理项目周报'})).status,'disabled_by_request');
 assert.equal((await createSkillDiscovery({...s.options,enabled:false}).ensure(request)).status,'disabled');
});
test('wrong bytes fail before validation; network/integrity failures back off across new tasks and never fake enablement',async t=>{
 const s=setup(t,{fetchResource:async()=>Buffer.from('wrong')});assert.equal((await s.manager.ensure(request)).status,'integrity_failed');assert.equal(s.validations(),0);assert.equal(s.j.checkpoint.skills.external,undefined);
 assert.equal((await createSkillDiscovery({...s.options,job:makeJob()}).ensure(request)).status,'backoff');assert.deepEqual(fs.readdirSync(path.join(s.dir,'quarantine')),[]);
});
test('cancellation aborts acquisition and leaves no active package or owned lock',async t=>{
 let cancelled=false;const s=setup(t);const mgr=createSkillDiscovery({...s.options,fetchResource:async(meta,{signal})=>{await new Promise((resolve,reject)=>{const timer=setTimeout(resolve,120);signal.addEventListener('abort',()=>{clearTimeout(timer);reject(Error('aborted'));},{once:true});});return s.options.fetchResource(meta);}});
 const pending=mgr.ensure({...request,cancelled:()=>cancelled});setTimeout(()=>cancelled=true,20);assert.equal((await pending).status,'cancelled');assert.equal(s.j.checkpoint.skills.external,undefined);assert.deepEqual(fs.readdirSync(path.join(s.dir,'locks')),[]);assert.deepEqual(fs.readdirSync(path.join(s.dir,'quarantine')),[]);
});
test('concurrent requests cannot duplicate install; a later task reuses the verified package',async t=>{
 const s=setup(t);const a=createSkillDiscovery({...s.options,validate:async()=>{await new Promise(r=>setTimeout(r,50));return{version:1,passed:true,networkSandbox:'macOS-deny-network'};}});
 const pending=a.ensure(request);const b=createSkillDiscovery({...s.options,job:makeJob()});assert.equal((await b.ensure(request)).status,'busy');assert.equal((await pending).status,'enabled');assert.equal((await b.ensure(request)).cached,true);assert.equal(s.calls(),6);
});
test('tampered active resources cannot be resumed; a live lock is never removed',async t=>{
 const s=setup(t);assert.equal((await s.manager.ensure(request)).status,'enabled');const active=path.join(s.dir,'active/public-internal-comms');const version=fs.readdirSync(active)[0];fs.appendFileSync(path.join(active,version,'resources/SKILL.md'),'tampered');assert.throws(()=>s.manager.context(['zhouzhi-documents']));await assert.rejects(()=>s.manager.ensure(request),/检查失败/);
 const other=setup(t);fs.mkdirSync(path.join(other.dir,'locks'));const lock=path.join(other.dir,'locks/public-internal-comms.lock');fs.writeFileSync(lock,JSON.stringify({pid:process.pid,at:Date.now()-60000,token:'other'}));assert.equal((await other.manager.ensure(request)).status,'busy');assert.ok(fs.existsSync(lock));
});
test('runtime exposes imported guides only within current tool scope and records actual discovery tool receipts',async t=>{
 const s=setup(t);const runtime=createSkillRuntime({job:s.j,capabilities:{artifacts:true,network:true,images:false},discoveryOptions:s.options});runtime.prepare();assert.equal((await runtime.discover({query:s.j.message})).status,'enabled');assert.match(runtime.context(),/public-internal-comms|Doc|comms/i);
 const tools=createAssistantTools({job:s.j,session:{files:[],messages:[]},skills:runtime,save(){}});assert.ok(tools.definitions.some(d=>d.name==='zhouzhi_discover_skill'));
 const response=await tools.execute('zhouzhi_discover_skill',{query:s.j.message},'discover-once');assert.equal(response.success,true);assert.equal(s.calls(),6);assert.ok(s.j.checkpoint.toolReceipts.some(r=>r.tool==='zhouzhi_discover_skill'));
 assert.equal((await tools.execute('run_shell',{command:'echo never'},'reject')).success,false);
});
test('actual macOS sandbox validates a real synthetic Office file with no business access', {skip:process.platform!=='darwin'},async t=>{
 const s=setup(t,{validate:validateSkillInIsolation});const result=await s.manager.ensure(request);assert.equal(result.status,'enabled',JSON.stringify(result));assert.ok(result.validation.syntheticDocxRoundTrip);assert.ok(result.validation.filesystemRestricted);
});
test('a dead installer lease is recovered while a symlinked activation directory stays outside the write scope',async t=>{
 const s=setup(t);fs.mkdirSync(path.join(s.dir,'locks'));fs.writeFileSync(path.join(s.dir,'locks/public-internal-comms.lock'),JSON.stringify({pid:2147483646,at:Date.now()-60000,token:'dead'}));assert.equal((await s.manager.ensure(request)).status,'enabled');
 const other=setup(t),outside=fs.mkdtempSync(path.join(os.tmpdir(),'zhouzhi-outside-'));t.after(()=>fs.rmSync(outside,{recursive:true,force:true}));fs.symlinkSync(outside,path.join(other.dir,'active'));assert.equal((await other.manager.ensure(request)).status,'integrity_failed');assert.deepEqual(fs.readdirSync(outside),[]);
});
test('a resumed job never silently upgrades a pinned source or guide',async t=>{
 const s=setup(t);assert.equal((await s.manager.ensure(request)).status,'enabled');const changed=structuredClone(catalog);changed[0].guide+=' updated';const file=path.join(s.dir,'new-catalog.json');fs.writeFileSync(file,JSON.stringify({version:1,entries:changed}));
 const resumed=createSkillDiscovery({...s.options,catalogFile:file});await assert.rejects(()=>resumed.ensure(request),/已更新/);assert.equal(s.calls(),6);
});
test('verified theme colors bind to actual document design; explicit later user colors release that binding',async t=>{
 const {officeDesign}=await import('../server/office-design.mjs');const s=setup(t);s.j.message='新建Word简报，使用现代极简主题，不要额外附主题样册';
 const runtime=createSkillRuntime({job:s.j,capabilities:{artifacts:true,network:true},discoveryOptions:s.options});assert.equal((await runtime.discover({query:s.j.message})).status,'enabled');assert.equal(s.j.checkpoint.skillTheme.id,'modern-minimalist');
 const tools=createAssistantTools({job:s.j,session:{files:[],messages:[]},skills:runtime,save(){}});
 const args={title:'简报',purpose:'brief',accent:'#3A6B63',density:'comfortable',rationale:'模拟模型误用默认绿色'};
 assert.equal((await tools.execute('zhouzhi_document_design',args,'theme')).success,true);const design=officeDesign('简报','',s.j.checkpoint.documentDesigns['简报']);assert.equal(design.accent,'36454F');assert.equal(design.ink,'36454F');
 s.j.guidance=[{message:'请按我的新要求使用#275DA6作为强调色'}];await runtime.discover({query:s.j.message});assert.equal(s.j.checkpoint.skillTheme,undefined);
 args.accent='#275DA6';assert.equal((await tools.execute('zhouzhi_document_design',args,'user-color')).success,true);assert.equal(officeDesign('简报','',s.j.checkpoint.documentDesigns['简报']).accent,'275DA6');
});
