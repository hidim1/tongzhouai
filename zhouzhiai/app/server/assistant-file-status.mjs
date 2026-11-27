import fs from 'node:fs';import {createHash} from 'node:crypto';
// Display recognition coverage, never a claim of complete review or accuracy.
// Image hashes are cached only while path and filesystem identity stay unchanged.
// OCR read/delivery guards still independently enforce byte provenance.
const imageSignatures=new WeakMap();
const stamp=stat=>[stat.dev,stat.ino,stat.size,stat.mtimeNs,stat.ctimeNs].join(':');
function imageSourceState(file){
 try{const stat=fs.lstatSync(file.path,{bigint:true});if(!stat.isFile())return 'unavailable';if(stat.size>12n*1024n*1024n)return 'changed';const key=stamp(stat),cached=imageSignatures.get(file);let digest;
  if(cached?.path===file.path&&cached.stamp===key)digest=cached.digest;
  else{digest=createHash('sha256').update(fs.readFileSync(file.path)).digest('hex');if(stamp(fs.lstatSync(file.path,{bigint:true}))!==key)return 'changed';imageSignatures.set(file,{path:file.path,stamp:key,digest});}
  return digest===file.ocr.signature?'current':'changed';
 }catch{return 'unavailable';}
}
export function assistantFileStatus(file){
 if(file.error)return '解析失败';
 if(/\.(png|jpe?g)$/i.test(file.name||'')){
  const ocr=file.ocr,p=ocr?.pages?.[1];
  if(!/^[a-f0-9]{64}$/.test(ocr?.signature||'')||ocr.totalPages!==1||Object.keys(ocr.pages||{}).length!==1||p?.page!==1||typeof p.text!=='string'||!Array.isArray(p.tables)||!Array.isArray(p.uncertain))return '图片参考 · 待识别';
  const state=imageSourceState(file);if(state!=='current')return state==='changed'?'图片已变化 · 需重新识别':'图片暂不可读取';
  const doubts=new Set(p.uncertain.filter(x=>typeof x==='string'&&x.trim())).size;
  return '图片文字已识别 · 1页'+(doubts?' · '+doubts+'处待核对':'');
 }
 if(file.unsupported||!Array.isArray(file.scanPages)||!file.scanPages.length)return file.status;
 const total=file.pageCount;
 if(!Number.isSafeInteger(total)||total<1||file.scanPages.some(p=>!Number.isSafeInteger(p)||p<1||p>total))return '扫描状态待核对';
 const scan=[...new Set(file.scanPages)],ocr=file.ocr;
 const recognized=/^[a-f0-9]{64}$/.test(ocr?.signature||'')&&ocr.totalPages===total?scan.flatMap(page=>{
  const p=ocr.pages?.[page];return p?.page===page&&typeof p.text==='string'&&Array.isArray(p.tables)&&Array.isArray(p.uncertain)?[p]:[];
 }):[];
 const prefix=scan.length<total?'文字层已提取 · ':'';
 if(!recognized.length)return prefix+'扫描页待识别';
 const doubts=recognized.reduce((n,p)=>n+new Set(p.uncertain.filter(x=>typeof x==='string'&&x.trim())).size,0);
 return prefix+'扫描页已识别 '+recognized.length+'/'+scan.length+(doubts?' · '+doubts+'处待核对':'');
}
