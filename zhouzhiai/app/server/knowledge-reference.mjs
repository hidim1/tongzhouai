// Shared organizational manuals only. Never reads member workspaces or accepts a file path.
import fs from 'node:fs';import path from 'node:path';
import {KnowledgeStore,KNOWLEDGE_PARSER_VERSION} from './knowledge-store.mjs';
import {knowledgeAnswerInstructions} from './knowledge-ai.mjs';
import {caseScope,casePage,caseSheetTopic,namedScope,materialFilter,lookupFocus,focusPosition,focusRank,namedTopic,topicRank,topicMatch} from './knowledge-graph.mjs';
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
function snippet(text,terms,focus,topic){
 const first=terms=>terms.map(t=>focusPosition(text,t)).filter(n=>n>=0).sort((a,b)=>a-b)[0];
 const lower=text.toLowerCase(),positions=terms.map(t=>lower.indexOf(t)).filter(n=>n>=0);
 const anchor=first(focus.models)??first(focus.materials)??first(focus.instruments)??topicMatch(text,topic).offset??(positions.length?Math.min(...positions):0);
 const start=Math.max(0,anchor-180);return {text:text.slice(start,start+1800),offset:start,truncated:start>0||text.length>start+1800};}
export function knowledgeLookup(dataDir,{query,offset=0,limit=5},question=''){
 if(!knowledgeAllowed())throw Error('当前账号无权读取膜设备知识库');
 if(!Number.isSafeInteger(offset)||offset<0||offset>500||!Number.isSafeInteger(limit)||limit<1||limit>8)throw Error('读取范围无效');
 const terms=knowledgeTerms(typeof query==='string'?query.normalize('NFKC'):query);if(!terms.length)return {sources:[],note:'未提取到明确查询词，请提供设备名称、型号或具体知识点。'};
 const store=new KnowledgeStore({dataDir,readOnly:true});try{
  const subject=['膜壳','离心泵','计量泵','螺杆泵','变频器','触摸屏','电渗析','反渗透','超滤','纳滤','过滤器','换热器','传感器','流量计','压力表','阀门','电源','膜','泵','阀','罐'].find(t=>query.includes(t));
  const scope=caseScope(query),named=namedScope(store.db,question)||namedScope(store.db,query);
  const sheet=!named&&caseSheetTopic(query,scope,store.db);
  scope.compareSheets=!!sheet;
  const topic=named?namedTopic(query):sheet||'',topicScore=topicRank(store.db,topic,['u.text','r.text'],scope);
  const focus=lookupFocus(query),rank=focusRank(store.db,focus,['u.text','r.text']);
  const docs=subject&&!named&&!scope.filter&&!focus.models.length&&!focus.materials.length?store.db.prepare('SELECT id,title,category FROM documents').all().filter(d=>d.title.includes(subject)||d.category.includes(subject)):[];
  const documentFilter=docs.length?' AND d.id IN ('+docs.map(()=>'?').join(',')+')':'';
  const material=materialFilter(store.db,named,focus,['u.text','r.text']);
  const exactMaterial=focus.materials.includes(query.trim().toLowerCase());
  const clauses=terms.map(t=>{const focused=['清洗','安装','报警','故障','压力','温度','保存','接线','维护','密封'].includes(t),weight=focused?12:1;return '(CASE WHEN instr(lower(d.title),?)>0 THEN '+(focused?16:4)+' ELSE 0 END + CASE WHEN instr(lower(u.text),?)>0 THEN '+weight+' ELSE 0 END + CASE WHEN instr(lower(coalesce(r.text,\'\')),?)>0 THEN '+weight+' ELSE 0 END)';});
  const params=terms.flatMap(t=>[t,t,t]);
  const rows=store.db.prepare(casePage(`SELECT d.title,${scope.group} AS case_id,${scope.boost} AS case_bonus,v.revision,v.id versionId,u.id,u.ordinal,u.label,u.kind,u.text,r.text ocrText,r.review_required ocrNeedsReview,(${rank.sql}) focus_score,(${topicScore.sql}) topic_score,(${clauses.join('+')}) score FROM documents d JOIN document_versions v ON v.id=d.current_version_id JOIN extractions e ON e.blob_sha256=v.blob_sha256 AND e.parser_version=? JOIN content_units u ON u.extraction_id=e.id LEFT JOIN ocr_jobs j ON j.source_unit_id=u.id AND j.engine_version='mac-text-v1' LEFT JOIN ocr_results r ON r.job_id=j.id WHERE u.kind<>'media'${documentFilter}${scope.filter}${named?.filter||''}${material.sql} AND (length(u.text)>0 OR length(r.text)>0) AND (${exactMaterial?'focus_score>0':'score>0 OR focus_score>0 OR topic_score>0'+(scope.counts.length>1&&!named&&!rank.params.length?' OR case_id>0':'')})`,scope,`focus_score DESC,topic_score DESC,(score+case_bonus) DESC,${scope.counts.length>1||sheet?'title,ordinal,id':'d.title,u.ordinal,u.id'}`)).all(...rank.params,...topicScore.params,...params,KNOWLEDGE_PARSER_VERSION,...docs.map(d=>d.id),...(named?.params||[]),...material.params,limit+1,offset);
  return {query,...(named?.missing.length?{missingDocuments:named.missing,note:'当前库未匹配指定文件名称或版本，请核对原件。不可用其他资料冒充。'}:{}),sources:rows.slice(0,limit).map(u=>({sourceId:u.versionId+':'+u.ordinal,versionId:u.versionId,ordinal:u.ordinal,title:u.title,revision:u.revision,location:u.label,kind:u.kind,native:snippet(u.text,terms,focus,topic),ocr:u.ocrText?{...snippet(u.ocrText,terms,focus,topic),requiresConfirmation:!!u.ocrNeedsReview}:null})),nextOffset:rows.length>limit?offset+limit:null,coverage:'按查询词读取当前版本的相关片段，未进行全库语义检索或全文核实。未命中不代表知识不存在。',instructions:knowledgeAnswerInstructions};
 }finally{store.close();}
}
