import fs from 'node:fs';import {createHash} from 'node:crypto';
import {taskFailure} from './assistant-recovery.mjs';
const digest=file=>createHash('sha256').update(fs.readFileSync(file)).digest('hex');
// Ephemeral audit input only: do not copy document bodies into job receipts.
export async function shortAuditReads({job,files,get,extractDocument,snapshot,cancelled}){
 if(typeof extractDocument!=='function')return [];
 const byId=new Map(files.map(f=>[f.id,f])),hashes=new Map((snapshot?.files||[]).map(f=>[f.id,f.sha256])),out=[],seen=new Set();let characters=0;
 for(const r of [...(job.checkpoint?.toolReceipts||[])].reverse()){
  if(r.tool!=='zhouzhi_read_file')continue;const id=r.arguments?.id;if(seen.has(id))continue;seen.add(id);
  const file=byId.get(id),coverage=job.checkpoint?.readCoverage?.[id],hash=hashes.get(id);let meta;try{meta=JSON.parse(r.summary);}catch{continue;}
  if(r.failed||r.arguments?.offset!==0||!file?.path||! /\.(?:txt|md|csv|xlsx)$/i.test(file.name)||!coverage?.complete||! /^[a-f0-9]{64}$/.test(hash||'')||meta?.id!==id||meta.offset!==0||meta.end!==meta.totalCharacters||meta.nextOffset!==null||meta.totalCharacters!==coverage.total||meta.totalCharacters<1||meta.totalCharacters>2000||out.length>=4||characters+meta.totalCharacters>6000)continue;
  if(cancelled())throw taskFailure('TASK_CANCELLED','已停止任务');
  const parsed=await get(id);if(parsed.visualContent||parsed.unreadablePages?.length||parsed.error||parsed.unsupported||typeof parsed.text!=='string'||parsed.text.length!==meta.totalCharacters)continue;
  if(digest(file.path)!==hash)throw taskFailure('TASK_SOURCE_CHANGED','资料在核对前发生变化，已停止交付。请确认原件后继续。');
  const fresh=await extractDocument(file.path);if(cancelled())throw taskFailure('TASK_CANCELLED','已停止任务');
  if(digest(file.path)!==hash)throw taskFailure('TASK_SOURCE_CHANGED','资料的提取内容或版本发生变化，已停止交付。请确认原件后继续。');
  if(fresh?.error||fresh?.unsupported||typeof fresh?.text!=='string')throw taskFailure('TASK_SOURCE_UNAVAILABLE','资料暂时无法重新读取，已停止交付。请稍后重试，已有结果会保留。');
  if(fresh.text!==parsed.text)throw taskFailure('TASK_SOURCE_CHANGED','资料的提取内容发生变化，已停止交付。请确认原件后继续。');
  if(fresh.visualContent||fresh.scanPages?.length)continue;
  characters+=parsed.text.length;out.push({callId:r.callId,sourceSha256:hash,value:{...meta,text:parsed.text,visualReviewRequired:false}});
 }
 return out;
}
