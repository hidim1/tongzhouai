import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {projectDir} from './store.mjs';
import {engineeringKey,normalizeStepOne} from '../shared/membrane-step-one.mjs';
export const sourceHash=b=>createHash('sha256').update(b).digest('hex');
export const sourceInputHash=d=>sourceHash(engineeringKey(normalizeStepOne(d)));
export const backfillDirectory=(p,id)=>{if(!/^source-backfill-[a-f0-9-]{36}$/.test(id))throw Error('资料回填记录无效');return path.join(projectDir(p.id),'source-backfills',id);};
export function currentSourceBackfill(p,draft,node){
 const pointer=p.stepOneSourceBackfills?.[node?.id];if(!pointer)return null;
 try{
  const dir=backfillDirectory(p,pointer.jobId),bytes=fs.readFileSync(path.join(dir,'result.json'));if(sourceHash(bytes)!==pointer.resultHash)throw Error();
  const result=JSON.parse(bytes);if(result.nodeId!==node.id||result.moduleType!==node.type)throw Error();
  const proposal=p.stepOneFiles?.uploads?.filter(f=>f.kind==='proposal').at(-1);if(proposal?.id!==result.sources.proposalId||sourceHash(fs.readFileSync(proposal.path))!==result.sources.proposalSha256)throw Error();
  const drawings=JSON.parse(fs.readFileSync(path.join(projectDir(p.id),'step-one/process-drawings/index.json'))),drawing=drawings.at(-1);if(drawing?.id!==result.sources.drawingId)throw Error();
  const file=path.join(projectDir(p.id),'step-one/process-drawings',drawing.id+drawing.extension);if(sourceHash(fs.readFileSync(file))!==result.sources.drawingSha256)throw Error();
  return{...result,currentInputsChanged:sourceInputHash(draft)!==pointer.appliedHash};
 }catch{return null;}
}
// Software-only source upgrades must preserve an explicitly adopted list.
export function retainedSourceAcceptance(project,current,ruleRevision){
 if(!current||current.rulesRevision===ruleRevision||current.currentInputsChanged)return null;
 const files=project.stepOneFiles,entries=files?.exports||[];
 const accepted=entries.find(d=>d.id===files?.activeScaleDocumentId);
 if(accepted?.kind!=='scale'||accepted.nodeId!==current.nodeId||
    accepted.sourceRevision!==project.stepOne?.revision||!accepted.costWriteback?.listHash)return null;
 const root=entries.find(d=>d.kind==='scale'&&!d.costWriteback&&d.nodeId===accepted.nodeId&&
  d.fingerprint===accepted.fingerprint&&d.sha256===accepted.costWriteback.rootScaleSha256);
 if(!root)return null;
 try{
  if(sourceHash(fs.readFileSync(root.path))!==root.sha256||
     sourceHash(fs.readFileSync(accepted.path))!==accepted.sha256)return null;
 }catch{return null;}
 return {accepted,root};
}
export function sourceBackfillNodeIds(p){if(!p.stepOneSourceBackfills)return[];const d=normalizeStepOne(p.stepOne?.draft||{});return d.processRoutes.nodes.filter(n=>n.type&&currentSourceBackfill(p,d,n)).map(n=>n.id);}
export function sourceBackfillReadback(p,result){
 const dir=backfillDirectory(p,result.id),dxf=fs.readFileSync(path.join(dir,'drawing.dxf')),receipt=JSON.parse(fs.readFileSync(path.join(dir,'native-receipt.json')));
 if(sourceHash(dxf)!==result.sources.dxfSha256||receipt.sourceSha256!==result.sources.drawingSha256||receipt.dxfSha256!==result.sources.dxfSha256)throw Error('资料回填的图纸回读证明不一致，请重新核对');
 return{source:'verified-source-backfill-readback',buffer:dxf,jobId:receipt.jobId,nativeJobId:receipt.jobId,originalDwgSha256:result.sources.drawingSha256,dxfSha256:result.sources.dxfSha256,verified:{passed:true,sourceBackfillId:result.id,viewId:result.view.id}};
}
