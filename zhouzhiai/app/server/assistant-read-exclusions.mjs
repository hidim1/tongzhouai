// Only current user instructions and exact, scoped filenames can deny access.
// Filenames are opaque tokens: their spelling cannot supply a read command.
import {imperativeBie} from './assistant-language.mjs';
export function readExclusionScope(message,files){
 const named=files.filter(f=>typeof f.id==='string'&&typeof f.name==='string'&&f.name),names=[...new Set(named.map(f=>f.name))].sort((a,b)=>b.length-a.length),tokens=new Map(names.map((name,i)=>[name,'FILETOKEN'+i+'X']));
 let text=String(message??'').replace(/```[\s\S]*?```|<untrusted_text\b[^>]*>[\s\S]*?<\/untrusted_text>/gi,' ').replace(/^\s*>.*$/gm,' ');
 text=text.replace(/“([^”]*)”|「([^」]*)」|『([^』]*)』|"([^"\n]*)"|`([^`\n]*)`/g,(_,...groups)=>tokens.get((groups.slice(0,5).find(v=>v!==undefined)||'').trim())||' ');
 for(const name of names)text=text.replaceAll(name,tokens.get(name));
 text=text.replace(/(FILETOKEN\d+X)\s*[，,]\s*(?=FILETOKEN\d+X)/g,'$1、');
 const denied=new Set(),negative='(?:不要|禁止|不得|'+imperativeBie+'|不用|无需|不需要|不必|先不|暂不)\\s*(?:再|继续)?\\s*(?:读取|阅读|打开|查看|解析|读)(?:\\s*(?:或|和|及|并)\\s*使用)?',list='FILETOKEN\\d+X(?:\\s*(?:、|和|与|及|以及|或)\\s*FILETOKEN\\d+X)*';
 let unresolved=false;
 for(const clause of text.split(/[，,。；;！!？?\n]/)){
  if(/(?:附件|文件|原文|示例)(?:中|里|内)?(?:写着|说|提到|要求)|(?:解释|讨论|举例|转述).*(?:不要|禁止|不得|不用)|(?:是否|要不要|能否|什么意思|如何)/.test(clause))continue;
  const matches=[...clause.matchAll(new RegExp(negative+'\\s*(?:(?:这份|这张|附件|文件|图片)\\s*)?('+list+')','g')),...clause.matchAll(new RegExp('('+list+')\\s*(?:都|均)?\\s*'+negative,'g'))];
  const covered=[];for(const m of matches){
   if(/(?:不是|并非|并不是|没有让|没有要求)\s*$/.test(clause.slice(0,m.index)))continue;
   covered.push([m.index,m.index+m[0].length]);
   for(const token of m[1].match(/FILETOKEN\d+X/g)||[])denied.add(token);
  }
  for(const m of clause.matchAll(new RegExp(negative,'g'))){
   if(/(?:不是|并非|并不是|没有让|没有要求)\s*$/.test(clause.slice(0,m.index)))continue;
   if(!covered.some(([a,b])=>m.index>=a&&m.index<b))unresolved=true;
  }
 }
 return {excludedIds:new Set(named.filter(f=>denied.has(tokens.get(f.name))).map(f=>f.id)),unresolved};
}
export const explicitReadExclusions=(message,files)=>readExclusionScope(message,files).excludedIds;
export const unresolvedReadExclusion=(job,files)=>files.length>0&&readExclusionScope([job.message,...(job.guidance||[]).map(g=>g.message)].join('\n'),files).unresolved;
export function readExcludedIds(job,files){
 return new Set([...(job.readExcludedFileIds||[]),...explicitReadExclusions([job.message,...(job.guidance||[]).map(g=>g.message)].join('\n'),files)]);
}
// Prior assistant prose may contain old attachment excerpts without complete
// provenance. Keep message indexes, but do not reintroduce it into a restricted
// turn. User instructions and this turn's own scoped results remain available.
export function readScopedHistory(job,messages,files){
 const excluded=unresolvedReadExclusion(job,files)?new Set(files.map(f=>f.id)):readExcludedIds(job,files);if(!excluded.size)return messages;
 return messages.map(m=>m.role==='assistant'&&m.jobId!==job.id?{role:m.role,text:'[本轮未开放旧答复内容，避免复用已排除资料]',files:[]}:{...m,files:(m.files||[]).filter(f=>!excluded.has(f.id))});
}
