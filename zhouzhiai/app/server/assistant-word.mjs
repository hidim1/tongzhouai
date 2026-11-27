import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {makeDocument} from './preview-document.mjs';
import {verifyOfficeContent} from './office-content.mjs';
import {verifyWordPdf} from './assistant-pdf.mjs';
import {renderOffice,reviewOffice} from './office-render.mjs';
import {assertWordPageLimit} from './assistant-word-page-limit.mjs';
import {assistantDocumentFonts} from './assistant-fonts.mjs';
import {verifyWordOriginalImages,verifyPdfOriginalImages} from './assistant-original-image.mjs';

const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const changed=()=>Object.assign(Error('文件在预检后发生变化，已停止交付'),{code:'TASK_SOURCE_CHANGED'});
// Private candidates: no downloadable registration before semantic and visual review.
export async function prepareReviewedWord(title,body,buildDir,options={}){
 const images=options.originalImages||[],imageIdentity=images.map(({name,sha256})=>({name,sha256}));
 const key=hash(JSON.stringify({version:2,title,body,design:options.design??null,omitTitle:options.omitTitle===true,pageLimit:options.pageLimit??null,readable:options.readable===true,...(images.length?{originalImages:imageIdentity}:{})}));
 const dir=path.join(buildDir,key),file=path.join(dir,'candidate.docx'),receipt=path.join(dir,'prepared.json');
 if(options.cancelled?.())throw Error('已停止任务');
 let cached;try{cached=JSON.parse(await fs.readFile(receipt,'utf8'));}catch(error){if(error.code!=='ENOENT')throw changed();}
 if(cached){
  if(cached.key!==key||!cached.pdf?.startsWith(dir+path.sep)||path.extname(cached.pdf)!=='.pdf'||hash(await fs.readFile(file))!==cached.sourceSha256||hash(await fs.readFile(cached.pdf))!==cached.pdfSha256)throw changed();
  return {...cached,file,reused:true};
 }
 await fs.mkdir(dir,{recursive:true});const fonts=await assistantDocumentFonts(title,body,options),attempts=[];let check,rendered,compactSpacing=false;
 while(true){
  if(options.cancelled?.())throw Error('已停止任务');
  await makeDocument(title,body,file,{...fonts,readableLayout:options.readable===true,compactSpacing,design:options.design,adaptiveLayout:true,omitTitle:options.omitTitle===true,keepQuantitiesTogether:true,originalImages:images});
  await verifyWordOriginalImages(file,images);
  check=await verifyOfficeContent(file,{format:'docx',title,body,omitTitle:options.omitTitle===true,preserveFillBlanks:true});
  rendered=await renderOffice(file,path.join(dir,compactSpacing?'compact':'normal'),{cancelled:options.cancelled,rasterize:false,preserveImageResolution:!!images.length});
  attempts.push({pageCount:rendered.totalPages,compactSpacing,readableLayout:options.readable===true});
  await fs.writeFile(path.join(dir,'page-limit.json'),JSON.stringify({limit:options.pageLimit??null,attempts},null,2));
  try{assertWordPageLimit(rendered.totalPages,options.pageLimit);break;}catch(error){if(error.code!=='WORD_PAGE_LIMIT_FAILED'||compactSpacing)throw error;compactSpacing=true;}
 }
 const text=await verifyWordPdf(file,rendered.pdf,{cancelled:options.cancelled,allowBodyPageBreaks:true});
 await verifyPdfOriginalImages(rendered.pdf,images,options.cancelled);
 if(options.cancelled?.())throw Error('已停止任务');
 const result={key,sourceSha256:hash(await fs.readFile(file)),pdf:rendered.pdf,pdfSha256:hash(await fs.readFile(rendered.pdf)),check:{...check,...fonts.fontProof,renderedTextVerified:true,renderedTextVerificationVersion:text.pdfContentVersion,checkedRenderedParagraphs:text.checkedParagraphs,pageCount:rendered.totalPages,...(images.length?{originalImageSha256:imageIdentity.map(i=>i.sha256),originalImagesVerified:true}:{}),...(options.pageLimit?{pageLimit:options.pageLimit,pageLimitVerified:true,compactSpacing,pageAttempts:attempts}:{})}};
 await fs.writeFile(receipt,JSON.stringify(result,null,2));return {...result,file,reused:false};
}
export async function createReviewedWord(title,body,target,buildDir,options={}){
 try{
  for(let attempt=0;attempt<2;attempt++){
   const prepared=await prepareReviewedWord(title,body,options.preflightDir||path.join(buildDir,'prepare'),{...options,readable:attempt===1});
   if(options.cancelled?.())throw Error('已停止任务');
   await fs.copyFile(prepared.file,target);
   try{
    const reviewed=await reviewOffice(target,path.join(buildDir,'review-'+attempt),{...options,preparedPdf:{path:prepared.pdf,sha256:prepared.pdfSha256,sourceSha256:prepared.sourceSha256}});
    if(options.cancelled?.())throw Error('已停止任务');
    if(options.pdfTarget)await fs.copyFile(prepared.pdf,options.pdfTarget);
    return {...prepared.check,pageCount:reviewed.pageCount,allPagesReviewed:reviewed.allPagesReviewed,preflightReused:prepared.reused};
   }catch(error){if(error.code!=='OFFICE_LAYOUT_FAILED'||attempt===1||options.cancelled?.())throw error;}
  }
 }catch(error){await fs.rm(target,{force:true});if(options.pdfTarget)await fs.rm(options.pdfTarget,{force:true});throw error;}
}
