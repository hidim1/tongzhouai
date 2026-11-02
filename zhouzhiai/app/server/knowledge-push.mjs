// Shared library only. No member workspaces, model configuration or filesystem paths in the feed.
import fs from 'node:fs';import path from 'node:path';import {createHash} from 'node:crypto';import {DatabaseSync} from 'node:sqlite';
import {KnowledgeStore,knowledgeFile} from './knowledge-store.mjs';
import {knowledgeTips} from './knowledge-tips.mjs';
const topics={installation:'安装',commissioning:'调试与投运',operation:'启停与运行',maintenance:'维护保养',troubleshooting:'故障排查',storage:'储存保管',safety:'安全前提'};
export function curatedKnowledgePush(data){
 const pointer=path.join(data,'knowledge/curated/current-installation-maintenance.json');if(!fs.existsSync(pointer))return [];
 let db,source;
 try{
  const meta=JSON.parse(fs.readFileSync(knowledgeFile(data,'knowledge/curated/current-installation-maintenance.json'),'utf8'));
  if(meta.exposure!=='backend_only'||typeof meta.databaseRelativePath!=='string'||!meta.databaseRelativePath.startsWith('knowledge/curated/'))return [];
  db=new DatabaseSync(knowledgeFile(data,meta.databaseRelativePath),{readOnly:true});source=new KnowledgeStore({dataDir:data,readOnly:true});
  const docs=new Map(source.db.prepare('SELECT d.id,v.id versionId,v.blob_sha256 hash FROM documents d JOIN document_versions v ON v.id=d.current_version_id').all().map(d=>[d.id,d]));
  const cards=db.prepare("SELECT c.*,p.document_id,p.location,d.version_id,d.source_sha256,d.title sourceTitle FROM knowledge_cards c JOIN source_pages p ON p.page_id=c.page_id JOIN source_documents d ON d.document_id=p.document_id WHERE c.review_status='visual_source_checked' AND c.engineering_approved=0 ORDER BY c.id").all();
  const facts=new Map();for(const f of db.prepare('SELECT * FROM knowledge_facts ORDER BY card_id,sequence').all()){if(!facts.has(f.card_id))facts.set(f.card_id,[]);facts.get(f.card_id).push(f.statement);}
  const links=new Map();for(const r of db.prepare('SELECT * FROM required_context_links ORDER BY card_id,required_card_id').all()){if(!links.has(r.card_id))links.set(r.card_id,[]);links.get(r.card_id).push(r.required_card_id);}
  const valid=new Map(cards.filter(c=>{const d=docs.get(c.document_id);return d?.versionId===c.version_id&&d.hash===c.source_sha256&&facts.get(c.id)?.length;}).map(c=>[c.id,c]));
  const result=[];
  for(const c of valid.values()){
   const deps=links.get(c.id)||[];if(deps.some(id=>!valid.has(id)))continue;
   const conditions=deps.flatMap(id=>facts.get(id)||[]),limitations=JSON.parse(c.limitations_json),points=facts.get(c.id);
   const details=[...(conditions.length?['先确认这些前提：',...conditions.map((v,i)=>(i+1)+'. '+v),'']:[]),'资料要点：',...points.map((v,i)=>(i+1)+'. '+v),...(limitations.length?['','适用限制：',...limitations.map(v=>'• '+v)]:[]),'','请核对具体型号、工况及完整手册；本条是资料片段，不是独立作业规程。'].join('\n');
   // Never cut off prerequisites or warnings to fit a bubble. The renderer scrolls the full text.
   if(details.length>10000||c.equipment_scope.length>1200)throw Error('知识条目超出桌面展示范围，需要分页');
   result.push({id:createHash('sha256').update(meta.dataset+':'+c.id).digest('hex').slice(0,24),kind:'curated',text:c.title,headline:c.title,subject:c.equipment_scope,details,topic:topics[c.topic]||'设备知识',title:c.sourceTitle,label:c.location});
  }
  return result;
 }finally{db?.close();source?.close();}
}
// A prose edit is valid only for the exact source-backed entry it was reviewed against.
export function applyKnowledgeProse(tips,prose){return tips.map(t=>{
 const edit=prose?.[t.id],hash=createHash('sha256').update(JSON.stringify(t)).digest('hex');
 if(!edit||edit.sourceHash!==hash||edit.decision!=='pass'||!['spoken','expanded'].every(k=>typeof edit[k]==='string'&&edit[k].length>=12&&edit[k].length<=10000))return t;
 return {...t,spoken:edit.spoken,expanded:edit.expanded};
});}
export function desktopKnowledgeTips(data){
 const tips=[...curatedKnowledgePush(data),...knowledgeTips(data)];let prose;
 try{prose=JSON.parse(fs.readFileSync(knowledgeFile(data,'knowledge/desktop-prose.json'),'utf8')).items;}catch{}
 return applyKnowledgeProse(tips,prose);
}
