import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {createHash} from 'node:crypto';
import {createKnowledgeDiagnosis as createService} from '../server/knowledge-diagnosis.mjs';
import {KnowledgeStore} from '../server/knowledge-store.mjs';
import {memberRouteAllowed} from '../server/member-policy.mjs';
import {readWebSource} from '../server/assistant-research.mjs';
// Simulate a model choosing both retrieval tools. All evidence comes from the real handlers.
function createKnowledgeDiagnosis(options){
 const ask=options.ask;
 return createService({...options,ask:async(...args)=>{
  const {tools}=args[6];if(!tools)return ask(...args);
  const local=await tools.execute('search_manuals',{query:'离心泵 故障',offset:0});
  const pub=await tools.execute('verify_public_sources',{});
  if(!pub.success)throw Error('公开来源不可用');
  return ask(...[args[0],args[1]+'\n'+local.contentItems[0].text+'\n'+pub.contentItems[0].text,...args.slice(2)]);
 }});
}
async function until(check){for(let i=0;i<200;i++){if(check())return;await new Promise(r=>setTimeout(r,2));}throw Error('missing expected action');}
const input={component:'离心泵 型号未知',problem:'内部工况标记 INTERNAL_ONLY：流量下降，有异响。',publicQuery:'离心泵 汽蚀 故障排查',requestId:'request_12345678'};
const quote='Check the suction line for air leaks before restarting the pump.';
const found={sources:[{title:'Manufacturer manual',url:'https://manufacturer.example/manual',quote}]};
const result=(basis='external',sourceIds=['W1'])=>({summary:'可能与吸入侧有关，不能确认已发生汽蚀。',causes:[{cause:'吸入侧进气',basis,sourceIds,checks:['按现场规程停机隔离后检查吸入管路。'],solution:'根据适用型号说明书处理漏气点。',verification:'由合格人员确认恢复条件后复测流量和异响。'}],missingInfo:['补充型号及入口压力、单位。'],stopConditions:['异常振动或泄漏时停止运行，由合格人员确认。']});
const page={url:found.sources[0].url,title:'真实厂家手册',text:'Troubleshooting. '+quote+' Follow the model manual.',retrievedAt:'2026-11-09T00:00:00Z',publishedAt:'',fingerprint:'a'.repeat(64)};
function temp(t){const data=fs.mkdtempSync(path.join(os.tmpdir(),'knowledge-diagnosis-'));t.after(()=>fs.rmSync(data,{recursive:true,force:true}));return data;}
async function settled(s){for(let i=0;i<200;i++){if(!s.isRunning())return s.status().questions[0];await new Promise(r=>setTimeout(r,5));}throw Error('task did not settle');}
async function manual(data,text='离心泵维护：停机后检查吸入管路。MANUAL_PRIVATE_MARKER'){const base=path.join(data,'snapshot');fs.mkdirSync(base+'/原始资料/泵',{recursive:true});const bytes='Synthetic manual';fs.writeFileSync(base+'/原始资料/泵/离心泵.pdf',bytes);fs.writeFileSync(base+'/资料来源与校验清单.json',JSON.stringify({version:1,fileCount:1,source:{reportedFileCount:1},archive:{sha256:'a'.repeat(64)},files:[{relativePath:'泵/离心泵.pdf',bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')}]}));const db=new KnowledgeStore({dataDir:data});await db.importSnapshot({snapshotRelativePath:'snapshot'});db.complete(db.claim(),{status:'text_ready',units:[{ordinal:1,kind:'page',label:'第1页',text,status:'text',structured:{}}],notes:[],issues:[]});db.close();}
test('search receives only public query; real manual + checked original are cited without altering library',async t=>{
 const data=temp(t);await manual(data);const dbfile=data+'/knowledge/knowledge.sqlite3',before=fs.readFileSync(dbfile);let calls=0;
 const s=createKnowledgeDiagnosis({dataDir:data,readSource:async()=>page,ask:async(id,text,schema,images,progress,effort,options)=>{calls++;if(options.allowWebSearch){assert(!text.includes('INTERNAL_ONLY'));assert(!text.includes('MANUAL_PRIVATE_MARKER'));options.onSearchEvent({id:'web1',action:{type:'search'}});return found;}assert.equal(effort,'medium');assert(text.includes('INTERNAL_ONLY'));assert(text.includes('MANUAL_PRIVATE_MARKER'));return {...result(),causes:[...result().causes,...result('library',['K1']).causes]};}});
 s.start(input);const r=await settled(s);assert.equal(r.status,'completed');assert.equal(calls,2);assert.equal(r.webStatus,'verified');assert.equal(r.sources.length,2);assert.equal(r.sources[0].location,'第1页');assert(!JSON.stringify(r).includes(data));assert.equal(r.sources[1].title,page.title);assert.deepEqual(fs.readFileSync(dbfile),before);
 const raw=JSON.parse(fs.readFileSync(data+'/preview/knowledge-diagnoses.json'));assert.equal(raw[0].searchEvents.length,1);assert.equal(fs.statSync(data+'/preview/knowledge-diagnoses.json').mode&0o777,0o600);
});
test('unmatched/fabricated excerpts and local URLs cannot become external evidence',async t=>{
 const data=temp(t);let reads=0;const s=createKnowledgeDiagnosis({dataDir:data,readSource:async()=>{reads++;return {...page,text:'Unrelated text'};},ask:async(...args)=>args[6].allowWebSearch?{sources:[...found.sources,{...found.sources[0],url:'http://127.0.0.1/admin'}]}:result('general',[])});s.start(input);const r=await settled(s);assert.equal(r.status,'completed');assert.equal(reads,1);assert.equal(r.sources.length,0);assert.equal(r.webStatus,'no_verified_sources');assert.match(r.result.summary,/未取得可核验/);
});
test('idempotency prevents duplicate AI runs; concurrent different requests are rejected',async t=>{
 const data=temp(t);let resolve,calls=0;const s=createKnowledgeDiagnosis({dataDir:data,readSource:async()=>page,ask:async(...args)=>{calls++;return args[6].allowWebSearch?new Promise(r=>resolve=r):result();}});const a=s.start(input);assert.equal(s.start(input).question.id,a.question.id);assert.throws(()=>s.start({...input,requestId:'another_12345678'}),e=>e.status===409);await until(()=>resolve);resolve(found);assert.equal((await settled(s)).status,'completed');assert.equal(s.start(input).question.id,a.question.id);assert.equal(calls,2);
});
test('cancelling while retrieving a page prevents analysis and output, including late completion',async t=>{
 const data=temp(t);let release,reading=false,calls=0;const s=createKnowledgeDiagnosis({dataDir:data,readSource:async()=>{reading=true;return new Promise(r=>release=r);},ask:async()=>{calls++;return found;}});s.start(input);while(!reading)await new Promise(r=>setTimeout(r,1));await s.stop();release(page);const r=await settled(s);assert.equal(r.status,'cancelled');assert.equal(r.result,null);assert.equal(calls,1);
});
test('upstream auth failures stop without repeated calls or leaking diagnostics',async t=>{
 const data=temp(t);let calls=0;const s=createService({dataDir:data,ask:async()=>{calls++;throw Error('sk-secret upstream https://private');}});s.start(input);const r=await settled(s);assert.equal(calls,1);assert.equal(r.status,'failed');assert(!JSON.stringify(r).includes('sk-secret'));assert.equal(r.result,null);
});
test('timeout retains a private failure code and a fresh explicit retry can run without changing input',async t=>{
 const data=temp(t);let failed=true;
 const s=createService({dataDir:data,readSource:async()=>page,ask:async(...args)=>{if(failed)throw Object.assign(Error('private upstream detail'),{code:'AI_TASK_TIMEOUT'});if(args[6].allowWebSearch)return found;await args[6].tools.execute('verify_public_sources',{});return result();}});
 s.start(input);const first=await settled(s);assert.equal(first.status,'failed');assert.match(first.error,/超时/);assert.equal(first.failureCode,undefined);assert(!JSON.stringify(first).includes('private upstream detail'));
 assert.equal(JSON.parse(fs.readFileSync(data+'/preview/knowledge-diagnoses.json'))[0].failureCode,'AI_TASK_TIMEOUT');
 failed=false;s.start({...input,requestId:'explicit_retry_12345678'});const second=await settled(s);assert.equal(second.status,'completed');assert.notEqual(second.id,first.id);
});
test('unknown citations, wrong source types and empty steps never deliver a solution',async t=>{
 for(const bad of [result('external',['W999']),result('library',['W1']),{...result(),causes:[{...result().causes[0],checks:['']}]}]){const s=createKnowledgeDiagnosis({dataDir:temp(t),readSource:async()=>page,ask:async(...a)=>a[6].allowWebSearch?found:bad});s.start(input);const r=await settled(s);assert.equal(r.status,'failed');assert.equal(r.result,null);}
});
test('verified evidence gets its own prompt and contradictory source status is rejected',async t=>{
 for(const summary of ['本次未取得可核验的外部原文。','已核对公开原文，具体型号适用性待确认。']){
  const s=createKnowledgeDiagnosis({dataDir:temp(t),readSource:async()=>page,ask:async(...a)=>{if(a[6].allowWebSearch)return found;assert(!a[1].includes('本次未取得可核验的外部原文'));assert(a[1].includes('verified'));return {...result(),summary};}});s.start(input);const r=await settled(s);assert.equal(r.status,summary.startsWith('本次未')?'failed':'completed');if(r.status==='failed')assert.equal(r.result,null);
 }
});
test('histories are workspace-isolated, followups use owned completed records and restart marks interruption',async t=>{
 const data=temp(t),other=temp(t);const options={readSource:async()=>page,ask:async(...a)=>a[6].allowWebSearch?found:result()};const s=createKnowledgeDiagnosis({dataDir:data,...options});s.start(input);const first=await settled(s);const foreign=createKnowledgeDiagnosis({dataDir:other,...options});assert.deepEqual(foreign.status().questions,[]);assert.throws(()=>foreign.start({...input,parentId:first.id}),e=>e.status===400);
 const next=createKnowledgeDiagnosis({dataDir:data,...options,ask:async(...a)=>{if(a[6].allowWebSearch){assert(!a[1].includes('previous'));return found;}assert(a[1].includes(first.result.summary));return result();}});next.start({...input,requestId:'followup_12345678',parentId:first.id});assert.equal((await settled(next)).status,'completed');
 const file=data+'/preview/knowledge-diagnoses.json',rows=JSON.parse(fs.readFileSync(file));rows[0].status='running';fs.writeFileSync(file,JSON.stringify(rows));assert.equal(createKnowledgeDiagnosis({dataDir:data,...options}).status().questions.at(-1).status,'interrupted');
});
test('members can only read/start own questions and stop, while admin library mutation stays blocked',()=>{
 for(const method of ['GET','HEAD','POST'])assert(memberRouteAllowed({path:'/api/knowledge/questions',method}));
 assert(memberRouteAllowed({path:'/api/knowledge/questions/stop',method:'POST'}));
 for(const [path,method] of [['/api/knowledge/questions','DELETE'],['/api/knowledge/questions/stop','GET'],['/api/knowledge/admin/ai','POST'],['/api/knowledge/questions/other-user','GET']])assert(!memberRouteAllowed({path,method}));
});
test('larger manufacturer PDFs use bounded opt-in; default reader limits and public DNS checks remain',async()=>{
 const content='BT /F1 12 Tf 20 100 Td (Check the suction line before restarting.) Tj ET\n'+' '.repeat(2*1024*1024);
 const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',`<< /Length ${content.length} >>\nstream\n${content}\nendstream`,'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
 let pdf='%PDF-1.4\n';const offsets=[0];for(const [i,o] of objects.entries()){offsets.push(Buffer.byteLength(pdf));pdf+=`${i+1} 0 obj\n${o}\nendobj\n`;}
 const xref=Buffer.byteLength(pdf);pdf+='xref\n0 6\n0000000000 65535 f \n'+offsets.slice(1).map(o=>String(o).padStart(10,'0')+' 00000 n \n').join('')+`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
 const opts={resolver:async()=>[{address:'8.8.8.8',family:4}],request:async()=>({pdf:Buffer.from(pdf)})};
 await assert.rejects(readWebSource('https://manufacturer.example/manual.pdf',opts),/过大/);
 const page=await readWebSource('https://manufacturer.example/manual.pdf',{...opts,maxBytes:8*1024*1024,maxPages:300,maxTextCharacters:600000});assert.match(page.text,/Check the suction line/);assert.equal(page.pageCount,1);
 await assert.rejects(readWebSource('https://manufacturer.example/manual.pdf',{...opts,maxBytes:9*1024*1024}),/范围无效/);
 await assert.rejects(readWebSource('http://127.0.0.1/manual.pdf',{...opts,maxBytes:8*1024*1024}),/公开网页/);
});
test('agent can search, change keywords and read a version-bound page before answering a general question',async t=>{
 const data=temp(t);await manual(data);let turns=0;
 const service=createService({dataDir:data,ask:async(...args)=>{
  const {tools}=args[6];turns++;
  assert(!tools.definitions.some(t=>t.name==='verify_public_sources'));
  const call=async(name,args)=>JSON.parse((await tools.execute(name,args)).contentItems[0].text);
  const miss=await call('search_manuals',{query:'zzzzzzz',offset:0});assert.equal(miss.sources.length,0);
  const hit=await call('search_manuals',{query:'离心泵维护',offset:0});assert.equal(hit.sources.length,1);
  const page=await call('read_manual_page',{sourceId:hit.sources[0].sourceId,ordinal:1,offset:0});
  assert.match(page.source.quote,/检查吸入管路/);
  return {summary:'已查手册。',points:[{text:'停机后检查吸入管路。',basis:'library',sourceIds:[page.source.sourceId]}],missingInfo:[]};
 }});
 service.start({...input,mode:'question',publicQuery:''});
 const r=await settled(service);assert.equal(r.status,'completed');assert.equal(turns,1);assert.equal(r.webStatus,'disabled');assert.equal(r.steps.length,3);assert.equal(r.result.points[0].sourceIds[0],'K2');
});
test('同页换词和长页续读均保留精确引文位置，重新打开能直接核对',async t=>{
 const {readKnowledgePage}=await import('../server/knowledge-page.mjs');
 const data=temp(t);await manual(data,'吸入管路'+'甲'.repeat(3700)+'末段扬程记录');
 const service=createService({dataDir:data,ask:async(...args)=>{
  const {tools}=args[6],call=async(n,a)=>JSON.parse((await tools.execute(n,a)).contentItems[0].text);
  const first=(await call('search_manuals',{query:'吸入管路',offset:0})).sources[0];
  const last=(await call('search_manuals',{query:'末段扬程',offset:0})).sources[0];
  assert.notEqual(first.sourceId,last.sourceId);assert(last.offset>3200);
  const next=(await call('read_manual_page',{sourceId:first.sourceId,ordinal:1,offset:3200})).source;
  assert.equal(next.offset,3200);
  return {summary:'核对原页',points:[{text:'末段扬程记录',basis:'library',sourceIds:[last.sourceId,next.sourceId]}],missingInfo:[]};
 }});
 service.start({...input,mode:'question',publicQuery:''});
 const r=await settled(service);assert.equal(r.status,'completed',r.error);assert.equal(r.sources.length,3);
 for(const s of r.sources)assert(readKnowledgePage(data,s.versionId,s.ordinal,s.offset).nativeText.startsWith(s.quote));
});
test('answer without an actual tool read is rejected even if the model invents a receipt',async t=>{
 const service=createService({dataDir:temp(t),ask:async()=>result('general',[])});
 service.start(input);assert.equal((await settled(service)).status,'failed');
});
