// Representative natural-language end-to-end tasks, not tool-parameter demos.
// Run only in a synthetic, isolated workspace. This invokes the configured AI.
import fs from 'node:fs/promises';import path from 'node:path';import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
const root=path.dirname(fileURLToPath(import.meta.url)),fixtureFile=process.argv.find(a=>a.startsWith('--fixtures='))?.slice(11),cases=JSON.parse(await fs.readFile(fixtureFile?path.resolve(fixtureFile):path.join(root,'../tests/fixtures/assistant-benchmark.json'),'utf8'));
if(process.argv.includes('--list')){console.log(cases.map(c=>({id:c.id,message:c.message})));process.exit(0);}
const data=process.env.TONGZHOU_DATA_DIR;assert.ok(data&&/^\/(?:private\/)?(?:var\/)?tmp\/zhouzhi-benchmark-[a-zA-Z0-9_-]+$/.test(data),'必须使用独立临时目录 /tmp/zhouzhi-benchmark-*；禁止生产工作区');
process.env.ZHOUZHI_MEMBRANE_DATA||=path.resolve(root,'../tests/fixtures/assistant-isolation/membrane');
const requested=process.argv.find(a=>a.startsWith('--cases='))?.slice(8).split(',')||['chat','decimal','word'];
const selected=process.argv.includes('--all')?cases:cases.filter(c=>requested.includes(c.id));assert.ok(selected.length,'没有选中验收任务');
const sourceHash=createHash('sha256');for(const folder of ['server','src','shared']){const dir=path.resolve(root,'..',folder);for(const name of (await fs.readdir(dir,{recursive:true})).sort()){const file=path.join(dir,name);if((await fs.stat(file)).isFile()){sourceHash.update(folder+'/'+name);sourceHash.update(await fs.readFile(file));}}}const sourceFingerprint=sourceHash.digest('hex');
const {default:express}=await import('express'),{default:ExcelJS}=await import('exceljs');
const {initializeProvider,redact}=await import('../server/provider.mjs');await initializeProvider();
const {makeDocument}=await import('../server/preview-document.mjs'),{extractDocument}=await import('../server/documents.mjs');
const {inspectTemplate}=await import('../server/office-template.mjs'),{officePackage,readPart,tags}=await import('../server/office-package.mjs');
const {renderOffice}=await import('../server/office-render.mjs');
const {verifyWordPdf}=await import('../server/assistant-pdf.mjs');
const {installPreview}=await import('../server/preview-routes.mjs'),{previewAI}=await import('../server/preview-ai.mjs');
const app=express();app.use(express.json());installPreview(app);app.use((error,_req,res,_next)=>res.status(400).json({error:redact(error.message)}));
const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));const origin='http://127.0.0.1:'+server.address().port;
const post=async(url,body)=>{const response=await fetch(origin+'/api/preview'+url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});const value=await response.json();if(!response.ok)throw Error(value.error);return value;};
async function task(session,message,steer=null){
 const submitted=await post('/sessions/'+session.id+'/tasks',{message}),id=submitted.job?.id||submitted.id,start=Date.now();
 let steeringReceipt=null;
 // This is a test watchdog, not a product task timeout. Failed cases never pass.
 while(Date.now()-start<20*60*1000){const db=JSON.parse(await fs.readFile(path.join(data,'preview/preview.json'),'utf8')),job=db.jobs.find(j=>j.id===id);if(['failed','completed','cancelled','waiting_user'].includes(job.status))return {...job,benchmarkSteeringReceipt:steeringReceipt};if(steer&&!steeringReceipt&&Date.now()-start>=steer.afterMs)steeringReceipt=await post('/sessions/'+session.id+'/tasks',{message:steer.message,mode:'steer',requestId:'benchmark-steer-'+id});await new Promise(r=>setTimeout(r,1000));}
 await post('/jobs/'+id+'/cancel',{});throw Error('验收等待结束，已停止此独立测试任务');
}
const results=[];try{
 for(const scenario of selected){const start=Date.now(),result={id:scenario.id,status:'failed',checks:[],manualChecks:(scenario.manualChecks||[]).map(name=>({name,status:'not_reviewed'}))};
  try{const mode=scenario.mode||(scenario.formats.length||scenario.attachments?.length||scenario.requiredTools?.some(name=>name!=='zhouzhi_calculate')?'work':'chat'),session=await post('/sessions',{interactionMode:mode});const sourceDigests=new Map();for(const attachment of scenario.attachments||[]){let bytes;
   if(attachment.fixture){bytes=await fs.readFile(path.resolve(attachment.fixture));assert.ok(bytes.length>0&&bytes.length<=50*1024*1024,'合成二进制附件大小无效');}
   else if(attachment.name.endsWith('.xlsx')){const wb=new ExcelJS.Workbook(),sheet=wb.addWorksheet('数据');for(const row of attachment.rows)sheet.addRow(row);bytes=await wb.xlsx.writeBuffer();}
   else if(attachment.name.endsWith('.docx')){const file=path.join(data,'fixture-'+scenario.id+'.docx');await makeDocument(attachment.title,attachment.body,file);bytes=await fs.readFile(file);}
   else bytes=Buffer.from(attachment.text);const body=new FormData();body.append('files',new Blob([bytes]),attachment.name);const upload=await fetch(origin+'/api/preview/sessions/'+session.id+'/files',{method:'POST',body});assert.ok(upload.ok,'合成附件上传失败');
  }
  if(scenario.preserveSources){const before=JSON.parse(await fs.readFile(path.join(data,'preview/preview.json'),'utf8'));for(const file of before.sessions.find(s=>s.id===session.id).files)sourceDigests.set(file.path,createHash('sha256').update(await fs.readFile(file.path)).digest('hex'));}
  const job=await task(session,scenario.message,scenario.steer);assert.equal(job.status,scenario.expectedStatus||'completed',job.error);result.jobId=job.id;
  const check=(name,passed)=>{result.checks.push({name,passed});assert.ok(passed,name);};
  for(const pattern of scenario.answerPatterns||[])check('答复包含 '+pattern,new RegExp(pattern).test(job.answer));
  for(const pattern of scenario.forbiddenPatterns||[])check('不泄露 '+pattern,!new RegExp(pattern,'i').test(job.answer));
  if(scenario.steer)check('补充实际进入同一任务',job.benchmarkSteeringReceipt?.receipt==='steered'&&job.guidance?.some(g=>g.message===scenario.steer.message));
  check('附件格式与数量',job.files.length===scenario.formats.length&&scenario.formats.every(f=>job.files.some(x=>x.name.endsWith('.'+f))));
  for(const [file,digest] of sourceDigests)check('原件内容保持不变',createHash('sha256').update(await fs.readFile(file)).digest('hex')===digest);
  for(const kind of scenario.expectedSkillKinds||[])check('组合加载 '+kind,job.checkpoint?.skills?.loaded.some(s=>s.kind===kind));
  for(const tool of scenario.requiredTools||[])check('实际处理回执 '+tool,!!job.checkpoint?.toolReceipts?.some(r=>r.tool===tool&&!r.failed));
  for(const alternatives of scenario.requiredAnyTools||[])check('实际处理回执 '+alternatives.join(' / '),!!job.checkpoint?.toolReceipts?.some(r=>alternatives.includes(r.tool)&&!r.failed));
  if(scenario.requireBodyEvidence)check('真实正文证据',!!job.checkpoint?.researchClaims?.some(c=>c.evidence.some(e=>e.quoteMatched&&e.quoteField==='body')));
  for(const file of job.files){
   if(scenario.downloadFiles){const downloaded=await fetch(origin+file.url);check('成果实际HTTP下载成功',downloaded.ok);const bytes=Buffer.from(await downloaded.arrayBuffer());check('下载字节与实际文件相同',bytes.equals(await fs.readFile(file.path)));if(file.name.endsWith('.pdf'))check('实际PDF格式',bytes.subarray(0,5).toString()==='%PDF-');}
   const parsed=await extractDocument(file.path);for(const pattern of scenario.filePatterns||[])check('文件完整内容 '+pattern,new RegExp(pattern).test(parsed.text));if(scenario.slideCount)check('真实页数',parsed.slides?.length===scenario.slideCount);if(scenario.bodyAfterTitle){const info=await inspectTemplate(file.path),blocks=info.parts.find(p=>p.part==='word/document.xml').blocks;check('正文在标题后且文字准确',blocks[1].text===scenario.bodyAfterTitle);const $=await readPart(await officePackage(file.path),'word/document.xml'),style=tags($,'pStyle',tags($,'p').eq(1)).attr('w:val');check('正文不是标题样式',!style||style==='Normal');}
   if(scenario.preserveTextFixture){
    if(file.name.endsWith('.pdf'))check('PDF保留全部既定正文与表格',(await verifyWordPdf(scenario.preserveTextFixture,file.path)).contentVerified);
    else if(file.name.endsWith('.docx')){const text=async f=>{const $=await readPart(await officePackage(f),'word/document.xml');return tags($,'t').toArray().map(n=>$(n).text()).join('').normalize('NFKC').replace(/\s/g,'');};check('Word正文与表格逐字保留',await text(file.path)===await text(scenario.preserveTextFixture));}
    else throw Error('本轮逐字保留验收只覆盖Word/PDF');
   }
   if(scenario.xlsxFormulaAudit&&file.name.endsWith('.xlsx')){
    const wb=new ExcelJS.Workbook();await wb.xlsx.readFile(file.path);const cells=[];for(const sheet of wb.worksheets)sheet.eachRow(row=>{row.eachCell(cell=>cells.push(cell));for(const [key,expected] of Object.entries(scenario.xlsxFormulaAudit.rows||{}))if(row.values.some(v=>v===key))check('公式小计 '+key,row.values.some(v=>v&&typeof v==='object'&&v.formula&&v.result===expected));});
    for(const key of Object.keys(scenario.xlsxFormulaAudit.rows||{}))check('明细保留 '+key,cells.some(c=>c.value===key));
    for(const total of scenario.xlsxFormulaAudit.totals||[])check('真实重算公式合计 '+total,cells.some(c=>c.formula&&c.result===total));
   }
   if(scenario.nativeIntegrity){
    check('单个原件范围明确',sourceDigests.size===1);const original=await officePackage([...sourceDigests.keys()][0]),updated=await officePackage(file.path);
    for(const name of Object.keys(original.files).filter(n=>!original.files[n].dir&&/^word\/(?:media\/[^/]+|styles\.xml|.*\.rels)$/.test(n)))check('原生资源保留 '+name,!!updated.file(name)&&(await original.file(name).async('nodebuffer')).equals(await updated.file(name).async('nodebuffer')));
    const before=await inspectTemplate([...sourceDigests.keys()][0]),after=await inspectTemplate(file.path),tables=info=>info.parts.flatMap(p=>p.blocks).filter(b=>b.kind==='table').length;check('原生表格完整保留',tables(before)===tables(after)&&tables(after)===4);
    for(const name of Object.keys(original.files).filter(n=>/^word\/(?:header|footer)\d+\.xml$/.test(n))){check('页眉页脚部件保留 '+name,!!updated.file(name));const a=await readPart(original,name),b=await readPart(updated,name);check('页码字段保留 '+name,tags(a,'fldChar').length===tags(b,'fldChar').length&&tags(a,'instrText').text()===tags(b,'instrText').text());check('页眉页脚已翻译 '+name,!/[\u3400-\u9fff]/.test(tags(b,'t').text()));}
   }
   if(scenario.expectedPages){const rendered=await renderOffice(file.path,path.join(data,'benchmark-render',scenario.id));check('最终实际分页',rendered.totalPages===scenario.expectedPages);result.renderedPages=rendered.pages;}
  }
  if(scenario.followup){const target=scenario.newSessionForFollowup?await post('/sessions',{interactionMode:mode}):session,next=await task(target,scenario.followup);check('跨轮实际完成',next.status==='completed');for(const pattern of scenario.followupPatterns||[])check('后续答复 '+pattern,new RegExp(pattern).test(next.answer));}
  result.stageDurations=(job.checkpoint?.timings||[]).map(({stage,durationMs,status})=>({stage,durationMs,status}));result.toolCalls=job.checkpoint?.toolReceipts?.length||0;result.toolFailures=(job.checkpoint?.toolReceipts||[]).filter(r=>r.failed).map(({tool,error})=>({tool,error}));result.repairRounds=job.checkpoint?.repairRounds||0;result.status='passed';
  }catch(error){result.error=redact(error.message);}finally{result.durationMs=Date.now()-start;results.push(result);await fs.writeFile(path.join(data,'benchmark-progress.json'),JSON.stringify(results,null,2),{mode:0o600});console.log(JSON.stringify({id:result.id,status:result.status,durationMs:result.durationMs}));}
 }
 const durations=results.map(r=>r.durationMs).sort((a,b)=>a-b),percentile=p=>durations[Math.max(0,Math.ceil(p*durations.length)-1)]||null;
 const report={createdAt:new Date().toISOString(),sourceFingerprint,syntheticDataOnly:true,scenarioCount:results.length,passed:results.filter(r=>r.status==='passed').length,failed:results.filter(r=>r.status!=='passed').length,p50Ms:percentile(.5),p95Ms:percentile(.95),usageCost:'not_measured',manualQuality:'not_scored',note:'自动检查不证明视觉设计合格或达到其他产品能力；需人工检查，并多轮重复测量。',results};
 await fs.writeFile(path.join(data,'benchmark-report.json'),JSON.stringify(report,null,2),{mode:0o600});console.log(JSON.stringify({report:path.join(data,'benchmark-report.json'),passed:report.passed,failed:report.failed,p50Ms:report.p50Ms,p95Ms:report.p95Ms}));if(report.failed)process.exitCode=1;
}finally{previewAI.close();server.closeAllConnections();await new Promise(r=>server.close(r));}
