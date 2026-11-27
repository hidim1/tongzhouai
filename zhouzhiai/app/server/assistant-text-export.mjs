import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {parseMarkdown} from '../shared/markdown.mjs';
import {markRead} from './assistant-context.mjs';
import {assertPublicOutput} from './member-policy.mjs';
import {taskFailure} from './assistant-recovery.mjs';

const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
// Receives only the current, quote-stripped user instruction. This is a narrow
// optimization, never a general interpretation of "convert" or file contents.
export function literalTextExportIntent(text){
 if(!/(?:原样|原封不动|一字不改|不改写|不要改写|保持原文不变)/.test(text)||!/(?:转成|转换为|转换成|导出|另存|保存为)/.test(text))return false;
 const action=text.replace(/(?:不要|不用|无需|不需要|不必|禁止|不)(?:再|重新)?(?:翻译|改写|修改|改变|改动|润色|删减|增加|重写|重排)(?:正文|原文|文字|内容|原件)?/g,'');
 return !/(?:翻译|译成|润色|改写|总结|概括|提炼|摘要|分析|核对|检查|计算|重算|补充|新增|添加|插入|加上|替换|删除|删减|去掉|删掉|(?<!转)换成|改掉|改正|纠正|改成|改为|改动|修改|修订|校对|压缩|精简|扩写|解释|对比|合并|拼接|拆分|重组|节选|抽取|附加|增加|更新|第.{1,8}[章节段页]|只.{0,8}[章节段页])/.test(action);
}
export function literalTextSource(job,files,text){
 if(job.interactionMode==='chat'||job.editOnly||job.analysisMode==='audit'||job.guidance?.length||!literalTextExportIntent(text)||!(job.deliveryFormats||[]).length||job.deliveryFormats.some(f=>!['docx','pdf'].includes(f)))return null;
 const ids=new Set([...(job.fileIds||[]),...(job.priorOutputIds||[])]),available=[...new Map(files.filter(f=>ids.has(f.id)).map(f=>[f.id,f])).values()];
 const named=available.filter(f=>text.includes(f.name)),selected=named.length===1?named[0]:named.length===0&&available.length===1?available[0]:null;
 return selected&&/\.(md|txt)$/i.test(selected.name)?selected:null;
}
// Plain text must not turn #, *, HTML-like text or numbered lines into markup.
export function plainTextMarkdown(value){
 return value.split(/\r?\n/).map(line=>line.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/[\\`*_{}\[\]()#+\-.!|]/g,'\\$&').replace(/^[ \t]+/,s=>s.replace(/ /g,'&#32;').replace(/\t/g,'&#9;'))).join('  \n');
}
function sourceText(source){
 if(!/\.(md|txt)$/i.test(source.path||'')||path.extname(source.path).toLowerCase()!==path.extname(source.name).toLowerCase())throw Error('此资料不是可直接转换的文本原件');
 const stat=fs.statSync(source.path);if(!stat.isFile()||stat.size>262144)throw Error('直接转换仅支持256KB以内的UTF-8文本，请改用分段处理');
 const bytes=fs.readFileSync(source.path);if(bytes.length>262144)throw Error('原文超过直接转换大小范围，请改用分段处理');let raw;try{raw=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{throw Error('文本编码无法完整读取，请先提供UTF-8版本');}
 if(!raw.trim()||raw.includes('\0'))throw Error('文本原件为空或包含无法转换的内容');
 const body=/\.txt$/i.test(source.name)?plainTextMarkdown(raw):raw;
 function inspect(node){
  if(node.type==='list'&&node.ordered&&node.start!==1||node.type==='listItem'&&typeof node.checked==='boolean')throw Error('原文包含特殊编号或勾选状态，不能用简单转换改变其含义');
  if(['image','imageReference','html','linkReference','footnoteReference','footnoteDefinition','yaml','toml'].includes(node.type))throw Error('原文包含图片、引用对象或嵌入内容，不能用纯文本转换代替完整处理');
  for(const child of node.children||[])inspect(child);
 }
 inspect(parseMarkdown(body));assertPublicOutput({body});return {bytes,raw,body,sha256:hash(bytes)};
}
export async function exportLiteralText({job,source,args,artifact,cancelled,save}){
 if(!['docx','pdf'].includes(args.format)||!job.deliveryFormats.includes(args.format)||typeof artifact!=='function')throw Error('本轮未授权此格式转换');
 const cp=job.checkpoint,read=sourceText(source),priorSource=(cp.literalTextSources??={})[source.id];
 if(priorSource&&priorSource.sha256!==read.sha256)throw taskFailure('TASK_SOURCE_CHANGED','转换原件已发生变化，请重新上传确认版本后发送新任务');
 cp.literalTextSources[source.id]={sha256:read.sha256,bytes:read.bytes.length,textCharacters:read.raw.length};
 const title=String(args.title||path.basename(source.name,path.extname(source.name))).trim();if(!title||title.length>100)throw Error('成果标题无效');assertPublicOutput({title});
 const id=job.id+'-text-'+hash(source.id+'\0'+args.format).slice(0,20),existing=job.files.find(f=>f.id===id),check=cp.contentChecks?.[id];
 if(existing){
  if(!check?.contentVerified||check.sourceSha256!==read.sha256||!fs.existsSync(existing.path)||check.outputSha256!==hash(fs.readFileSync(existing.path)))throw taskFailure('TASK_SOURCE_CHANGED','已生成版本发生变化，不能复用旧验收结果');
  return {id:existing.id,name:existing.name,alreadyCreated:true,sourceCharacters:read.raw.length,validated:true};
 }
 if(cancelled())throw Error('已停止任务');markRead(cp,source.id,0,read.raw.length,read.raw.length);save();
 let verified;
 const file=await artifact(title,args.format,read.body,[],[],'通用输出',null,[],{jobId:job.id,artifactId:id,cancelled,adaptiveTextLayout:true,omitTitle:true,allowGeneratedImages:false,design:cp.documentDesigns?.[title]||cp.documentDesign,onContentVerified:value=>{verified=value;}});
 if(cancelled())throw Error('已停止任务');
 if(job.guidance?.length)throw taskFailure('TASK_AUDIT_CHANGED','转换期间收到新的要求，已停止旧版本交付，请继续按最新要求处理');
 if(hash(fs.readFileSync(source.path))!==read.sha256)throw taskFailure('TASK_SOURCE_CHANGED','转换期间原件发生变化，已停止交付');
 if(!verified?.contentVerified||verified.format!==args.format||file?.id!==id||path.extname(file.name).toLowerCase()!=='.'+args.format)throw Error('转换文件未完成真实内容与版式检查');
 (cp.contentChecks??={})[id]={...verified,artifactId:id,sourceSha256:read.sha256,outputSha256:hash(fs.readFileSync(file.path)),verifiedAt:new Date().toISOString()};
 job.files.push({...file,parentId:source.id});save();return {id,name:file.name,sourceCharacters:read.raw.length,sourceUnchanged:true,validated:true};
}
