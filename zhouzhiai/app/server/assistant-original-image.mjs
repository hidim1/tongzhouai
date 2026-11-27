import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {getDocumentProxy,getResolvedPDFJS} from 'unpdf';
import {embeddedImageDimensions} from './presentation-image-edit.mjs';
import {officePackage,readPart,tags} from './office-package.mjs';
import {instructionText} from './assistant-task-contract.mjs';

export const imageSha256=bytes=>createHash('sha256').update(bytes).digest('hex');
export const originalImageName=name=>/\.(?:png|jpe?g)$/i.test(name||'');

export function readOriginalImage(file){
 const fd=fs.openSync(file.path,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);
 try{
  const stat=fs.fstatSync(fd);
  if(!stat.isFile()||stat.size<4||stat.size>12*1024*1024)throw Error('原图必须是 12 MB 内的 PNG 或 JPEG 文件');
  const bytes=fs.readFileSync(fd),info=embeddedImageDimensions(bytes),sha256=imageSha256(bytes);
  if(bytes.length!==stat.size||!info.width||!info.height||info.width*info.height>24_000_000||
    !originalImageName(file.name)||(/\.png$/i.test(file.name)!==(info.extension==='png')))throw Error('原图文件格式或尺寸无法确认');
  if(file.material?.sha256&&file.material.sha256!==sha256)throw Object.assign(Error('选定的素材版本已发生变化，请重新选择'),{code:'TASK_SOURCE_CHANGED'});
  return {...info,bytes,sha256,id:file.id,name:file.name};
 }finally{fs.closeSync(fd);}
}

// File bytes only come from the current task's approved attachments.
export function originalImageRequest(message,formats,files){
 if(!formats.includes('docx'))return null;
 const images=files.filter(f=>originalImageName(f.name));
 const known=new Set(images.map(f=>f.name));
 const namedQuotes=message.replace(/“([^”]*)”|「([^」]*)」|『([^』]*)』|"([^"\n]*)"|`([^`\n]*)`/g,(quoted,...parts)=>{
  const name=parts.slice(0,5).find(v=>v!==undefined);
  return known.has(name)?'指定图片':quoted;
 });
 const plain=instructionText(namedQuotes),clauses=plain.split(/[，,。；;！!？?\n]/);
 const insertion=/(?:嵌入|插入|放进|放入|放到|贴入|贴进)/;
 if(!clauses.some(c=>insertion.test(c)&&/(?:原图|图片|图像|\.(?:png|jpe?g)\b)/i.test(c)&&!/不要|禁止|不可|不能|不用|无需|不必|不需要|别|是否|如何|怎么|例如|写着|提到|要求[：:]/.test(c.split(insertion)[0])))return null;
 const samePdf=formats.includes('pdf')&&/(?:同版|同一版式|保持版式一致|从(?:这份|该|同一份)?\s*Word\s*(?:另存|导出|转成|转换)[^。；\n]{0,12}PDF)/i.test(plain);
 const cited=images.filter(f=>message.includes(f.name));
 const candidates=cited.length?cited:/(?:原图|指定图片|上传的图片)/.test(plain)&&!/\.(?:png|jpe?g)\b/i.test(message)?images:[];
 const unique=new Set(candidates.map(f=>f.name)).size===candidates.length;
 return {samePdf,files:unique&&candidates.length===1?candidates:[]};
}

export function originalImageWordPairDraft(draft){
 const words=draft?.files?.filter(f=>f.format==='docx')||[];
 if(words.length!==1||draft.files.some(f=>!['docx','pdf'].includes(f.format)))return draft;
 const source=words[0],title=source.title.replace(/(?:\.(?:docx|pdf))+$/i,'').trim()||'工作成果';
 const word=source.title===title?source:{...source,title},pdf={...word,format:'pdf'};
 if(draft.files.length===2&&draft.files[0]===word&&JSON.stringify(draft.files[1])===JSON.stringify(pdf))return draft;
 return {...draft,files:[word,pdf]};
}

export async function verifyWordOriginalImages(file,images){
 if(!images.length)return;
 const zip=await officePackage(file),doc=await readPart(zip,'word/document.xml'),rels=await readPart(zip,'word/_rels/document.xml.rels');
 const drawings=tags(doc,'blip').toArray();
 if(drawings.length!==images.length||tags(doc,'srcRect').toArray().some(n=>Object.values(n.attribs||{}).some(v=>Number(v)!==0)))throw Error('Word 原图引用或裁切检查未通过');
 for(let i=0;i<images.length;i++){
  const id=drawings[i].attribs?.['r:embed'];
  const rel=tags(rels,'Relationship').filter((_i,n)=>rels(n).attr('Id')===id);
  const target=path.posix.normalize('word/'+(rel.attr('Target')||''));
  const media=id&&rel.length===1&&rel.attr('Type')?.endsWith('/image')&&rel.attr('TargetMode')!=='External'&&/^word\/media\/[^/]+\.(png|jpe?g)$/i.test(target)&&zip.file(target);
  if(!media||imageSha256(await media.async('nodebuffer'))!==images[i].sha256)throw Error('Word 嵌入内容与选定原图字节不一致');
 }
}

export async function verifyPdfOriginalImages(pdf,images,cancelled=()=>false){
 if(!images.length)return;
 const doc=await getDocumentProxy(new Uint8Array(fs.readFileSync(pdf)));
 const {OPS}=await getResolvedPDFJS();
 // The original pixel dimensions must survive an actual drawing on a page.
 const found=[];
 try{
  for(let i=1;i<=doc.numPages;i++){
   if(cancelled())throw Error('已停止任务');
   const page=await doc.getPage(i),ops=await page.getOperatorList();
   for(let j=0;j<ops.fnArray.length;j++){
    if(ops.fnArray[j]===OPS.paintImageXObject)found.push(ops.argsArray[j].slice(1,3));
    if(ops.fnArray[j]===OPS.paintInlineImageXObject){const [image]=ops.argsArray[j];found.push([image.width,image.height]);}
   }
  }
 }finally{if(typeof doc.destroy==='function')await doc.destroy();else await doc.loadingTask?.destroy();}
 for(const image of images){
  const at=found.findIndex(([w,h])=>w===image.width&&h===image.height);
  if(at<0)throw Error('PDF 实际页面未找到完整尺寸的指定图片');
  found.splice(at,1);
 }
}
