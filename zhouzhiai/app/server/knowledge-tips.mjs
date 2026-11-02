import fs from 'node:fs';import path from 'node:path';import {createHash} from 'node:crypto';
import {KnowledgeStore,KNOWLEDGE_PARSER_VERSION} from './knowledge-store.mjs';
export function validKnowledgeTip(tip,evidence){
 const source=evidence.find(s=>s.sourceId===tip?.sourceId),quote=tip?.quote;
 if(!source||typeof quote!=='string'||quote.trim().length<12||quote.length>110||/[<>]/.test(quote))return false;
 return source.nativeText.includes(quote)||(!source.ocrNeedsReview&&source.ocrText.includes(quote));
}
const fileFor=data=>path.join(data,'knowledge/idle-tips.json');
function read(data){const file=fileFor(data);if(!fs.existsSync(file))return [];if(fs.lstatSync(file).isSymbolicLink()||fs.lstatSync(path.dirname(file)).isSymbolicLink())throw Error('资料目录无效');return JSON.parse(fs.readFileSync(file,'utf8'));}
export function publishKnowledgeTip(data,{reviewId,index,publish=true}){
 if(typeof reviewId!=='string'||!Number.isSafeInteger(index)||index<0||typeof publish!=='boolean')throw Error('小知识选择无效');
 const reviews=JSON.parse(fs.readFileSync(path.join(data,'knowledge/ai-reviews.json'),'utf8')),review=reviews.find(r=>r.id===reviewId&&r.status==='completed'),tip=review?.result?.tips?.[index];
 if(!tip||!validKnowledgeTip(tip,review.evidence))throw Error('这条小知识需要重新分析或核对');
 const source=review.evidence.find(e=>e.sourceId===tip.sourceId),id=createHash('sha256').update(reviewId+':'+index).digest('hex').slice(0,24),rows=read(data),next=rows.filter(r=>r.id!==id);
 next.push({id,enabled:publish,text:tip.quote,documentId:source.documentId,versionId:source.versionId,title:source.title,revision:source.revision,ordinal:source.ordinal,label:source.label,publishedAt:new Date().toISOString()});
 const file=fileFor(data),tmp=file+'.next';fs.writeFileSync(tmp,JSON.stringify(next),{mode:0o600});fs.renameSync(tmp,file);return{id,enabled:publish};
}
export function knowledgeTips(data){
 if(!fs.existsSync(path.join(data,'knowledge/knowledge.sqlite3')))return [];
 const rows=read(data).filter(r=>r.enabled).slice(-100),store=new KnowledgeStore({dataDir:data,readOnly:true});
 try{return rows.filter(r=>{const doc=store.db.prepare('SELECT current_version_id FROM documents WHERE id=?').get(r.documentId);if(doc?.current_version_id!==r.versionId)return false;
 const u=store.db.prepare("SELECT u.text,r.text ocrText,r.review_required FROM document_versions v JOIN extractions e ON e.blob_sha256=v.blob_sha256 AND e.parser_version=? JOIN content_units u ON u.extraction_id=e.id LEFT JOIN ocr_jobs j ON j.source_unit_id=u.id AND j.engine_version='mac-text-v1' LEFT JOIN ocr_results r ON r.job_id=j.id WHERE v.id=? AND u.ordinal=?").get(KNOWLEDGE_PARSER_VERSION,r.versionId,r.ordinal);return u&&(u.text.includes(r.text)||(!u.review_required&&u.ocrText?.includes(r.text)));}).slice(-30).map(({id,text,title,revision,label})=>({id,text,title,revision,label}));}finally{store.close();}
}
