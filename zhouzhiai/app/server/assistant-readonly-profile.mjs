import fs from 'node:fs';import {createHash} from 'node:crypto';
import {instructionText} from './assistant-task-contract.mjs';
// This profile changes discovery and reasoning effort only. It grants no file
// access, creates no read receipts and never reuses a prior answer or verdict.
export function readonlyProfile({job,files=[],jobs=[],network=true}){
 const request=[job.message,...(job.guidance||[]).map(g=>g.message)].join('\n');
 const scoped=new Map(files.filter(f=>job.priorOutputIds?.includes(f.id)).map(f=>[f.id,f]));
 const named=[...scoped.values()].filter(f=>typeof f.name==='string'&&request.includes(f.name));
 const catalog=named.slice(0,12).map(({id,name,version})=>({id,name,...(Number.isSafeInteger(version)?{version}:{}),note:'仅目录；仍需读取当前文件，不是完成证明'}));
 const result={version:1,eligible:false,catalog,requiredReadIds:[],verifiedPages:0};
 if(files.some(f=>!scoped.has(f.id)&&request.includes(f.name)))return result;
 let syntax=request;for(const f of [...scoped.values()].sort((a,b)=>b.name.length-a.name.length))syntax=syntax.replaceAll(f.name,'[FILE]');syntax=instructionText(syntax);
 if(job.interactionMode!=='work'||job.editOnly||(job.deliveryFormats||[]).length||(job.fileIds||[]).length||network||!/^\s*(?:请)?\s*只读(?:核对|检查)/.test(syntax)||!/完整(?:读取|阅读|读完)/.test(syntax)||/摘要|节选|部分|只读第|只看第|尽调|深入|法律|医疗|投资/.test(syntax)||named.length<1||named.length>2||named.length!==scoped.size||new Set(named.map(f=>f.name)).size!==named.length)return result;
 let bytes=0,pages=0;
 for(const f of named){
  const owners=jobs.filter(j=>j.status==='completed'&&j.files?.some(x=>x.id===f.id&&x.path===f.path&&x.name===f.name));
  if(owners.length!==1||!/\.(?:docx|xlsx|pptx)$/i.test(f.name))return result;
  const proof=owners[0].checkpoint?.contentChecks?.[f.id];
  if(!proof?.nativeEditVerified||!proof.allPagesReviewed||!Number.isSafeInteger(proof.pageCount)||proof.pageCount<1||proof.pageCount>3||!/^[a-f0-9]{64}$/.test(proof.outputSha256||''))return result;
  try{const stat=fs.lstatSync(f.path);if(!stat.isFile()||stat.isSymbolicLink()||stat.size>2*1024*1024)return result;bytes+=stat.size;if(bytes>4*1024*1024)return result;if(createHash('sha256').update(fs.readFileSync(f.path)).digest('hex')!==proof.outputSha256)return result;}catch{return result;}
  pages+=proof.pageCount;if(pages>4)return result;
 }
 return {...result,eligible:true,requiredReadIds:named.map(f=>f.id),verifiedPages:pages};
}
