import fs from 'node:fs/promises';import path from 'node:path';import {spawn} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {RUNTIME} from './config.mjs';
import {officePackage,readPart,tags,tagPrefix} from './office-package.mjs';
import {createHash} from 'node:crypto';
import {reviewOfficePages} from './office-layout-review.mjs';
import {safeOfficeFormula} from './office-formula.mjs';
import {assertSafeOfficeResources} from './office-safety.mjs';
import {refreshWorkbookChartCaches} from './office-chart-cache.mjs';
export async function recalculateOffice(file,buildDir,{cancelled=()=>false}={}){
 const zip=await officePackage(file);await assertSafeOfficeResources(zip);if(Object.keys(zip.files).some(p=>/^xl\/(?:externalLinks|pivotTables)\//.test(p)))throw Error('含外部链接或透视表的工作簿暂不能可靠自动重算，请提供独立数据副本');
 const original=new Map();for(const name of Object.keys(zip.files).filter(p=>/^xl\/worksheets\/sheet\d+\.xml$/.test(p))){const $=await readPart(zip,name);tags($,'c').each((_i,n)=>{if(tags($,'f',$(n)).length)safeOfficeFormula(tags($,'f',$(n)).text());});original.set(name,$);}
 await fs.mkdir(buildDir,{recursive:true});const fresh=await officePackage(file);
 for(const name of original.keys()){const $=await readPart(fresh,name);tags($,'c').each((_i,n)=>{const c=$(n);if(tags($,'f',c).length){tags($,'v',c).remove();tags($,'f',c).attr('ca','1');c.removeAttr('t');}});fresh.file(name,$.xml(),{createFolders:false});}
 const inputs=path.join(buildDir,'inputs');await fs.mkdir(inputs,{recursive:true});const input=path.join(inputs,path.basename(file));await fs.writeFile(input,await fresh.generateAsync({type:'nodebuffer',compression:'DEFLATE'}));
 await runOffice(officeBinaries().office,['-env:UserInstallation='+pathToFileURL(path.join(buildDir,'profile')).href,'--headless','--convert-to','xlsx','--outdir',buildDir,input],{cancelled});
 const recalculated=await officePackage(path.join(buildDir,path.basename(file)));for(const [name,$] of original){const r=await readPart(recalculated,name),cells=new Map();tags(r,'c').each((_i,n)=>cells.set(r(n).attr('r'),r(n)));
  tags($,'c').each((_i,n)=>{const c=$(n);if(!tags($,'f',c).length)return;const computed=cells.get(c.attr('r'));if(!computed||!tags(r,'v',computed).length)throw Error('公式计算结果缺失，暂未交付');if(computed.attr('t')==='e'&&c.attr('t')!=='e')throw Error('更新后出现公式错误，暂未交付');tags($,'v',c).remove();c.append('<'+tagPrefix(c.get(0))+'v/>');tags($,'v',c).text(tags(r,'v',computed).text());const type=computed.attr('t');if(type)c.attr('t',type);else c.removeAttr('t');});zip.file(name,$.xml(),{createFolders:false});
 }
 // Preserve chart objects and styles; refresh only cached series with matching references.
 await refreshWorkbookChartCaches(zip,recalculated);
 await fs.writeFile(file,await zip.generateAsync({type:'nodebuffer',compression:'DEFLATE'}));return {recalculated:true};
}
export function officeBinaries(){const linux=process.platform==='linux';return{office:process.env.ZHOUZHI_OFFICE_BIN||(linux?'/usr/bin/soffice':path.join(RUNTIME,'bin/override/soffice')),pdfinfo:process.env.ZHOUZHI_PDFINFO_BIN||(linux?'/usr/bin/pdfinfo':path.join(RUNTIME,'bin/override/pdfinfo')),pdftoppm:process.env.ZHOUZHI_PDFTOPPM_BIN||(linux?'/usr/bin/pdftoppm':path.join(RUNTIME,'bin/override/pdftoppm'))};}
export function runOffice(binary,args,{cancelled=()=>false,timeout=240000}={}){return new Promise((resolve,reject)=>{
 if(cancelled())return reject(Error('已停止任务'));const child=spawn(binary,args,{stdio:['ignore','pipe','pipe'],windowsHide:true});let stdout='',settled=false;
 const done=(error)=>{if(settled)return;settled=true;clearTimeout(timer);clearInterval(poll);error?reject(error):resolve(stdout);};
 const timer=setTimeout(()=>{child.kill('SIGKILL');done(Error('文件渲染未完成，请减少单次处理范围后重试'));},timeout),poll=setInterval(()=>{if(cancelled()){child.kill('SIGKILL');done(Error('已停止任务'));}},300);
 child.stdout.on('data',v=>{stdout+=v;if(stdout.length>2*1024*1024){child.kill('SIGKILL');done(Error('文件渲染输出异常'));}});child.stderr.on('data',()=>{});child.on('error',()=>done(Error('文件预览服务不可用')));child.on('exit',code=>done(code?Error('文件渲染检查未完成'):null));
 });}
export async function renderOffice(file,buildDir,{cancelled=()=>false,firstPage=1,lastPage=null,scale=1600,clipEnd=false,rasterize=true,preserveImageResolution=false}={}){
 if(!Number.isSafeInteger(firstPage)||firstPage<1||lastPage!==null&&(!Number.isSafeInteger(lastPage)||lastPage<firstPage)||!Number.isSafeInteger(scale)||scale<800||scale>2400)throw Error('页面范围无效');
 await fs.mkdir(buildDir,{recursive:true});const renderDir=await fs.mkdtemp(path.join(buildDir,'render-')),bin=officeBinaries(),ext=path.extname(file).toLowerCase();let pdf=file;
 if(ext!=='.pdf'){
  if(!['.docx','.xlsx','.pptx'].includes(ext))throw Error('该文件格式暂无页面预览');const zip=await officePackage(file);
  await assertSafeOfficeResources(zip);
  const profile=pathToFileURL(path.join(renderDir,'profile')).href;
  const format=preserveImageResolution&&ext==='.docx'?'pdf:writer_pdf_Export:'+JSON.stringify({UseLosslessCompression:{type:'boolean',value:'true'},ReduceImageResolution:{type:'boolean',value:'false'}}):'pdf';
  await runOffice(bin.office,['-env:UserInstallation='+profile,'--headless','--convert-to',format,'--outdir',renderDir,file],{cancelled});pdf=path.join(renderDir,path.basename(file,ext)+'.pdf');
 }
 const info=await runOffice(bin.pdfinfo,[pdf],{cancelled}),count=Number(info.match(/^Pages:\s+(\d+)/m)?.[1]),end=clipEnd?Math.min(lastPage??count,count):lastPage??count;
 if(!count||count>5000||firstPage>count||end>count||end-firstPage+1>200)throw Error('文件页数或范围无法核对，单批最多200页，请分批处理');
 if(!rasterize)return {pdf,pages:[],totalPages:count,firstPage,lastPage:end};
 await runOffice(bin.pdftoppm,['-png','-f',String(firstPage),'-l',String(end),'-scale-to',String(scale),pdf,path.join(renderDir,'page')],{cancelled});const pages=(await fs.readdir(renderDir)).filter(n=>/^page-\d+\.png$/.test(n)).sort((a,b)=>Number(a.match(/\d+/)[0])-Number(b.match(/\d+/)[0])).map(n=>path.join(renderDir,n));if(pages.length!==end-firstPage+1)throw Error('文件预览页面不完整');return {pdf,pages,totalPages:count,firstPage,lastPage:end};
}
export async function reviewOffice(file,buildDir,{askAI,id,cancelled=()=>false,design=null,beforeReview,preparedPdf}={}){
 const hash=async()=>createHash('sha256').update(await fs.readFile(file)).digest('hex'),outputSha256=await hash();
 if(preparedPdf&&(preparedPdf.sourceSha256!==outputSha256||createHash('sha256').update(await fs.readFile(preparedPdf.path)).digest('hex')!==preparedPdf.sha256))throw Object.assign(Error('文件在预检后发生变化，已停止交付'),{code:'TASK_SOURCE_CHANGED'});
 const rendered=await renderOffice(preparedPdf?.path||file,buildDir,{cancelled});
 if(beforeReview)await beforeReview(rendered);
 if(cancelled())throw Error('已停止任务');
 const {pages,pdf}=rendered,report=await reviewOfficePages(pages,{askAI,id,cancelled,design});
 if(preparedPdf&&createHash('sha256').update(await fs.readFile(preparedPdf.path)).digest('hex')!==preparedPdf.sha256)throw Object.assign(Error('文件在页面检查期间发生变化，已停止交付'),{code:'TASK_SOURCE_CHANGED'});
 if(await hash()!==outputSha256)throw Object.assign(Error('文件在页面检查期间发生变化，已停止交付'),{code:'TASK_SOURCE_CHANGED'});
 await fs.writeFile(path.join(buildDir,'layout-review.json'),JSON.stringify({...report,outputSha256,reviewedAt:new Date().toISOString()},null,2));
 if(report.issues.length)throw Object.assign(Error('文件排版检查发现实际阅读障碍，暂未交付；请按具体页码和位置修复后重试'),{code:'OFFICE_LAYOUT_FAILED',issues:report.issues.slice(0,25)});
 return {pageCount:report.pageCount,allPagesReviewed:true,pdf};
}
export async function buildReviewedOffice({build,review,cancelled=()=>false}){
 if(cancelled())throw Error('已停止任务');await build(false);
 try{return await review(0);}catch(error){if(error.code!=='OFFICE_LAYOUT_FAILED'||cancelled())throw error;}
 // Only generated documents opt in. Original/native edits never enter this path.
 if(cancelled())throw Error('已停止任务');await build(true);return review(1);
}
