// Shared organizational manuals only. Never reads member workspaces or accepts a file path.
import fs from 'node:fs';import path from 'node:path';
import {KnowledgeStore,KNOWLEDGE_PARSER_VERSION} from './knowledge-store.mjs';
import {knowledgeAnswerInstructions} from './knowledge-ai.mjs';
import {knowledgeAllowed} from './member-permissions.mjs';
export const knowledgeReferenceInstructions=knowledgeAllowed()?'设备说明、安装、使用、维护和故障排查问题，可调用zhouzhi_knowledge读取已入库供应商资料。桌面智能体和对话使用同一知识来源。简单闲聊不读取知识库。'+knowledgeAnswerInstructions:'';
export function knowledgeAvailable(dataDir){return knowledgeAllowed()&&!!dataDir&&fs.existsSync(path.join(dataDir,'knowledge/knowledge.sqlite3'));}
export function knowledgeTerms(query){
 if(typeof query!=='string'||!query.trim()||query.length>240)throw Error('请用简短的设备名称、型号或知识点查询');
 const clean=query.toLowerCase().replace(/请问|一下|为什么|怎么|如何|什么|知识库|帮我|关于|有没有|告诉我|说明一下|的|是|了|吗|呢/g,' ');
 const terms=[...['清洗','安装','报警','故障','压力','温度','保存','接线','维护','密封'].filter(t=>clean.includes(t)),...(clean.match(/[a-z0-9][a-z0-9_.-]{1,40}/g)||[])];
 for(const word of clean.match(/[\u3400-\u9fff]{2,}/g)||[]){if(word.length<=8)terms.push(word);for(const n of [4,3,2])for(let i=0;i+n<=word.length;i++)terms.push(word.slice(i,i+n));}
 return [...new Set(terms)].filter(t=>t.length>1).slice(0,16);
}
function snippet(text,terms){const lower=text.toLowerCase(),positions=terms.map(t=>lower.indexOf(t)).filter(n=>n>=0),start=Math.max(0,(positions.length?Math.min(...positions):0)-180);return {text:text.slice(start,start+1800),offset:start,truncated:start>0||text.length>start+1800};}
export function knowledgeLookup(dataDir,{query,offset=0,limit=5}){
 if(!knowledgeAllowed())throw Error('当前账号无权读取膜设备知识库');
 if(!Number.isSafeInteger(offset)||offset<0||offset>500||!Number.isSafeInteger(limit)||limit<1||limit>8)throw Error('读取范围无效');
 const terms=knowledgeTerms(query);if(!terms.length)return {sources:[],note:'未提取到明确查询词，请提供设备名称、型号或具体知识点。'};
 const store=new KnowledgeStore({dataDir,readOnly:true});try{
  const subject=['膜壳','离心泵','计量泵','螺杆泵','变频器','触摸屏','电渗析','反渗透','超滤','纳滤','过滤器','换热器','传感器','流量计','压力表','阀门','电源','膜','泵','阀','罐'].find(t=>query.includes(t));
  const docs=subject?store.db.prepare('SELECT id,title,category FROM documents').all().filter(d=>d.title.includes(subject)||d.category.includes(subject)):[];
  const documentFilter=docs.length?' AND d.id IN ('+docs.map(()=>'?').join(',')+')':'';
  const clauses=terms.map(t=>{const focused=['清洗','安装','报警','故障','压力','温度','保存','接线','维护','密封'].includes(t),weight=focused?12:1;return '(CASE WHEN instr(lower(d.title),?)>0 THEN '+(focused?16:4)+' ELSE 0 END + CASE WHEN instr(lower(u.text),?)>0 THEN '+weight+' ELSE 0 END + CASE WHEN instr(lower(coalesce(r.text,\'\')),?)>0 THEN '+weight+' ELSE 0 END)';});
  const params=terms.flatMap(t=>[t,t,t]);
  const rows=store.db.prepare(`SELECT d.title,v.revision,v.id versionId,u.id,u.ordinal,u.label,u.kind,u.text,r.text ocrText,r.review_required ocrNeedsReview,(${clauses.join('+')}) score FROM documents d JOIN document_versions v ON v.id=d.current_version_id JOIN extractions e ON e.blob_sha256=v.blob_sha256 AND e.parser_version=? JOIN content_units u ON u.extraction_id=e.id LEFT JOIN ocr_jobs j ON j.source_unit_id=u.id AND j.engine_version='mac-text-v1' LEFT JOIN ocr_results r ON r.job_id=j.id WHERE u.kind<>'media'${documentFilter} AND (length(u.text)>0 OR length(r.text)>0) AND score>0 ORDER BY score DESC,d.title,u.ordinal,u.id LIMIT ? OFFSET ?`).all(...params,KNOWLEDGE_PARSER_VERSION,...docs.map(d=>d.id),limit+1,offset);
  return {query,sources:rows.slice(0,limit).map(u=>({sourceId:u.versionId+':'+u.ordinal,title:u.title,revision:u.revision,location:u.label,kind:u.kind,native:snippet(u.text,terms),ocr:u.ocrText?{...snippet(u.ocrText,terms),requiresConfirmation:!!u.ocrNeedsReview}:null})),nextOffset:rows.length>limit?offset+limit:null,coverage:'按查询词读取当前版本的相关片段，未进行全库语义检索或全文核实。未命中不代表知识不存在。',instructions:knowledgeAnswerInstructions};
 }finally{store.close();}
}
