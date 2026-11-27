// The visible per-page choice takes precedence over a last-used server choice.
export function selectedDocumentNode(nodes,choice,saved){const active=(nodes||[]).filter(n=>n.type);return active.some(n=>n.id===choice)?choice:active.some(n=>n.id===saved)?saved:active[0]?.id||null;}
// Reuse this project's current confirmed table version. No file selection or
// cross-project path is accepted by the second-step actions.
export async function prepareProjectDocuments(api,projectId,{both=false,nodeId:requestedNodeId=null}={}){
 const base='/preview/projects/'+encodeURIComponent(projectId),step=await api(base+'/step-one');
 if(!step.confirmed&&!step.sourceBackfillNodeIds?.length)throw Error('请先保存并确认步骤一，再核对或生成工艺流程图');
 const docs=await api(base+'/step-one/documents'),allNodes=step.draft.processRoutes.nodes,count=Number(step.draft.values?.F5)||allNodes.length,nodes=allNodes.slice(0,count).filter(n=>n.type),current=docs.exports.filter(d=>d.kind==='scale'&&d.sourceRevision===step.revision&&nodes.some(n=>n.id===d.nodeId)).at(-1),active=nodes.some(n=>n.id===docs.activeNodeId)?docs.activeNodeId:null,requested=requestedNodeId||null,nodeId=requested||active||current?.nodeId||nodes[0]?.id;
 if(requested&&(typeof requested!=='string'||!nodes.some(n=>n.id===requested)))throw Error('所选工艺节点已变化，请重新选择本次导出工艺节点');
 // The source revision alone does not cover changes to the calculation/BOM
 // rules. The export endpoint also checks the current ledger and template hash,
 // and reuses a file only when that full fingerprint still matches.
 if(!nodeId)throw Error('请先在步骤一选择工艺模块');if(!step.confirmed&&(both||!step.sourceBackfillNodeIds?.includes(nodeId)))throw Error('请先保存并确认步骤一，再核对或生成工艺流程图');const result={};for(const kind of both?['proposal','scale']:['scale']){result[kind]=await api(base+'/step-one/documents/export',{kind,expectedRevision:step.revision,originalSheetsOnly:true,nodeId});}return result;
}

// A linked result is usable only for the selected, saved source snapshot.
// An old in-memory file response must never re-enable it after confirmation.
export function projectEvidenceOutdated({sources,nodeId,currentNodeId,linked=false,projectFiles,editing=false,sourceRevision}){
 if(!sources)return false;
 if(editing||nodeId&&nodeId!==currentNodeId)return true;
 if(projectFiles?.uploaded&&sources.drawing?.sha256!==projectFiles.drawing?.sha256)return true;
 if(linked){const scale=projectFiles?.scale;if(!scale||!Number.isSafeInteger(sourceRevision)||sourceRevision<0||projectFiles.projectRevision!==sourceRevision||![scale.sha256,scale.acceptedFromSha256].includes(sources.scale?.sha256))return true;}
 return false;
}
