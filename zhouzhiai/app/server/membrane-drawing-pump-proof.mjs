import {readFilterRows} from './membrane-filter-omissions.mjs';
import {readValveRows} from './membrane-valve-roles.mjs';
import {createHash} from 'node:crypto';
import {KnowledgeStore,KNOWLEDGE_PARSER_VERSION} from './knowledge-store.mjs';
import {knowledgeAllowed} from './member-permissions.mjs';

const hash=text=>createHash('sha256').update(text).digest('hex');
const active=' FROM collections c JOIN documents d ON d.collection_id=c.id JOIN document_versions v ON v.id=d.current_version_id AND v.document_id=d.id JOIN import_items i ON i.import_id=c.current_import_id AND i.document_id=d.id AND i.version_id=v.id ';
const fields='SELECT c.id collectionId,c.current_import_id batch,d.source_relative_path file,v.blob_sha256 sha,v.id version';

// The original DWG and its same-revision material list must both still be active.
// Confirm only traceable tag matches and drawn omissions, never catalogue defaults.
export function pairedPumpProof(dataDir,drawingHash){
 if(!knowledgeAllowed()||!dataDir||!/^[a-f0-9]{64}$/.test(drawingHash))return null;
 let store;
 try{
  store=new KnowledgeStore({dataDir,readOnly:true});
  const db=store.db;db.exec('BEGIN');
  const drawings=db.prepare(fields+active+'WHERE v.blob_sha256=?').all(drawingHash);
  if(drawings.length!==1)return null;
  const d=drawings[0];
  if(!/-工艺流程图(?:-\d{8})?\.dwg$/i.test(d.file))return null;
  const file=d.file.replace(/-工艺流程图(?=(?:-\d{8})?\.dwg$)/i,'-工艺材料清单').replace(/\.dwg$/i,'.xlsx');
  const docs=db.prepare(fields+active+'WHERE c.id=? AND c.current_import_id=? AND d.source_relative_path=?').all(d.collectionId,d.batch,file);
  if(docs.length!==1)return null;
  const m=docs[0];
  const units=db.prepare("SELECT e.unit_count,u.ordinal,u.text,u.text_sha256,u.kind,u.status FROM extractions e JOIN content_units u ON u.extraction_id=e.id WHERE e.blob_sha256=? AND e.parser_version=? AND e.status='text_ready' ORDER BY u.ordinal").all(m.sha,KNOWLEDGE_PARSER_VERSION);
  if(!units.length||units.some((u,i)=>u.unit_count!==units.length||u.ordinal!==i+1||u.kind!=='sheet'||u.status!=='text'||hash(u.text)!==u.text_sha256))return null;
  const pairs=readPumpRows(units)||[],valves=readValveRows(units),filters=readFilterRows(units);
  if(!pairs.length&&!valves.length&&!filters.length)return null;
  return {revision:hash(JSON.stringify([d.version,d.batch,m.version,m.sha,units.map(u=>u.text_sha256)])),drawingHash,pairs,...(filters.length?{filters}:{}),...(valves.length?{valves}:{})};
 }catch{return null;}finally{store?.close();}
}

export function readPumpRows(units){
 const pairs=[];
 for(const unit of units)for(const line of unit.text.split(/\r?\n/)){
  if(!/S[1-9]PK5\d{3}/i.test(line))continue;
  const cells=line.split(/\s*\|\s*/).map(t=>/^([A-Z]+)(\d+)\s+(.+)$/.exec(t.trim()));
  if(cells.some(c=>!c||c[2]!==cells[0][2])||new Set(cells.map(c=>c[1])).size!==cells.length)return null;
  const {C,D,G,J,K}=Object.fromEntries(cells.map(c=>[c[1],c[3].trim()]));
  const power=[...String(D).matchAll(/(?:^|[,，\s])(\d+(?:\.\d+)?)\s*kW\b/gi)];
  if(!C?.includes('泵')||!/^增压泵(?:[AB12])?$/.test(K)||!/^S[1-9]PK5\d{3}$/.test(J)||G!=='1'||power.length!==1||Number(power[0][1])<=0)return null;
  pairs.push({tag:J,kw:Number(power[0][1]),ordinal:unit.ordinal,row:Number(cells[0][2])});
 }
 if(pairs.length!==2||new Set(pairs.map(p=>p.ordinal)).size!==1||new Set(pairs.map(p=>p.tag)).size!==2||new Set(pairs.map(p=>p.kw)).size!==2)return null;
 return pairs;
}
