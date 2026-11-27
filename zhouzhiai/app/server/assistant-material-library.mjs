import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {readOriginalImage,originalImageName,imageSha256} from './assistant-original-image.mjs';

const invalid=message=>Object.assign(Error(message),{status:400});
const missing=()=>Object.assign(Error('素材或指定版本不存在'),{status:404});
const field=(value,max)=>String(typeof value==='string'?value:'').replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,max);
const label=value=>field(value,80).replace(/[\\/:*?"<>|]/g,'_');
const searchable=value=>value.normalize('NFKC').toLowerCase();
const materialExt=/\.(png|jpe?g|pdf|docx|xlsx|pptx|md|txt|csv)$/i;
const versionName=(asset,v)=>asset.title.replace(materialExt,'')+'-V'+v.number+'-'+asset.id.slice(0,8)+'.'+v.extension;

export function verifyMaterialFile(file){
 if(originalImageName(file.name))return readOriginalImage(file);
 const extension=materialExt.exec(file.name)?.[1]?.toLowerCase();
 if(!extension)throw invalid('素材格式不受支持');
 const fd=fs.openSync(file.path,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);
 try{
  const stat=fs.fstatSync(fd);
  if(!stat.isFile()||stat.size<1||stat.size>12*1024*1024)throw invalid('素材文件须在 12 MB 以内');
  const bytes=fs.readFileSync(fd),sha256=imageSha256(bytes);
  if(bytes.length!==stat.size||file.material?.sha256&&file.material.sha256!==sha256)throw Object.assign(Error('选定的素材版本已发生变化，请重新选择'),{code:'TASK_SOURCE_CHANGED'});
  return {bytes,sha256,extension};
 }finally{fs.closeSync(fd);}
}

export function otherMaterialVersionIds(message,files){
 const names=new Map();
 for(const file of files){
  const asset=file.material?.assetId;
  if(!asset)continue;
  if(!names.has(asset))names.set(asset,[]);
  names.get(asset).push(file);
 }
 const clauses=message.split(/[，,。；;！!？?\n]/);
 return [...names.values()].flatMap(group=>group.filter(f=>{
  const mentions=clauses.filter(c=>c.includes(f.name));
  const denied=mentions.some(c=>/(?:不要|禁止|不得|不用|无需|不必|不需要|别)[^，。；\n]{0,30}$/.test(c.slice(0,c.indexOf(f.name))));
  return denied||group.length>1&&!mentions.length;
 }).map(f=>f.id));
}

// Each authenticated workspace has its own DATA directory. IDs never select
// a workspace, and no operation accepts a path or an owner from the client.
export function createMaterialLibrary(dir){
 const index=path.join(dir,'catalog.json');
 function load(){
  try{return JSON.parse(fs.readFileSync(index,'utf8'));}catch(error){if(error.code==='ENOENT')return [];throw error;}
 }
 function save(rows){
  const temp=path.join(dir,randomUUID()+'.tmp');
  try{fs.writeFileSync(temp,JSON.stringify(rows),{mode:0o600,flag:'wx'});fs.renameSync(temp,index);}finally{fs.rmSync(temp,{force:true});}
 }
 function getAsset(rows,id){const asset=rows.find(item=>item.id===id);if(!asset)throw missing();return asset;}
 function describe(asset){
  return {id:asset.id,title:asset.title,versions:asset.versions.map(v=>({...v,name:versionName(asset,v)})).reverse()};
 }
 return {
  search(query,offset){
   const terms=searchable(field(query,100)).split(/\s+/).filter(Boolean);
   const start=Math.max(0,Number.isSafeInteger(Number(offset))?Number(offset):0);
   const matches=load().filter(asset=>asset.versions.some(v=>{
    const metadata=searchable([asset.title,v.originalName,v.source,v.note].join('\n'));
    return terms.every(term=>/^v\d+$/.test(term)?term==='v'+v.number:metadata.includes(term));
   }));
   const page=matches.slice(start,start+25);
   return {items:page.map(describe),nextOffset:start+page.length<matches.length?start+page.length:null};
  },
  saveVersion(file,{assetId,title,source,note}={}){
   if(!file||!materialExt.test(file.name))throw invalid('请选择本对话中支持的 Office、PDF、文本或 PNG/JPEG 文件');
   const rows=load(),asset=assetId?getAsset(rows,assetId):{id:randomUUID(),title:label(title||file.name),versions:[]};
   if(!asset.title)throw invalid('请输入素材名称');
   if(rows.length>=500&&!assetId||asset.versions.length>=40)throw invalid('素材库已达到容量上限');
   const image=verifyMaterialFile(file);
   const prior=asset.versions.find(v=>v.sha256===image.sha256);
   if(prior)return describe(asset);
   const used=rows.reduce((sum,item)=>sum+item.versions.reduce((n,v)=>n+v.size,0),0);
   if(used+image.bytes.length>256*1024*1024)throw invalid('素材库已达到 256 MB 容量上限');
   const v={id:randomUUID(),number:asset.versions.length+1,originalName:field(file.name,150),source:field(source,180)||'由本人从会话资料保存',note:field(note,180),createdAt:new Date().toISOString(),sha256:image.sha256,size:image.bytes.length,extension:image.extension};
   fs.mkdirSync(dir,{recursive:true,mode:0o700});
   const target=path.join(dir,v.id+'.'+v.extension);
   fs.writeFileSync(target,image.bytes,{flag:'wx',mode:0o600});
   try{asset.versions.push(v);if(!assetId)rows.unshift(asset);save(rows);}catch(error){fs.rmSync(target,{force:true});throw error;}
   return describe(asset);
  },
  attachment(assetId,versionId){
   const asset=getAsset(load(),assetId),v=asset.versions.find(item=>item.id===versionId);
   if(!v)throw missing();
   const file={name:versionName(asset,v),path:path.join(dir,v.id+'.'+v.extension),size:v.size,material:{assetId,versionId,version:v.number,sha256:v.sha256,source:v.source}};
   verifyMaterialFile(file);
   return file;
  }
 };
}
