// Aggregate-only readiness view. Never exposes files, text, source URLs or internal configuration.
import fs from 'node:fs';import path from 'node:path';
import {KnowledgeStore} from './knowledge-store.mjs';
export function knowledgeSummary(dataDir,{admin=false}={}){
 if(!admin)return {searchEnabled:false,questionsEnabled:false};
 const empty={available:false,documents:0,ocr:{total:0,completed:0,pending:0,running:0,failed:0,reviewRequired:0},searchEnabled:false,questionsEnabled:false};
 if(!fs.existsSync(path.join(dataDir,'knowledge/knowledge.sqlite3')))return empty;
 let store;
 try{
  store=new KnowledgeStore({dataDir,readOnly:true});const summary=store.status();
  return {available:true,documents:summary.documents,ocr:store.ocrStatus(),searchEnabled:false,questionsEnabled:false};
 }catch{return empty;}
 finally{store?.close();}
}
