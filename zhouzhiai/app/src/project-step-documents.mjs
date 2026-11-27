// Reuse this project's current confirmed table version. No file selection or
// cross-project path is accepted by the second-step actions.
export async function prepareProjectDocuments(api,projectId,{both=false}={}){
 const base='/preview/projects/'+encodeURIComponent(projectId),step=await api(base+'/step-one');if(!step.confirmed)throw Error('请先保存并确认步骤一，再核对或生成工艺流程图');
 const docs=await api(base+'/step-one/documents'),allNodes=step.draft.processRoutes.nodes,count=Number(step.draft.values?.F5)||allNodes.length,nodes=allNodes.slice(0,count).filter(n=>n.type),current=docs.exports.filter(d=>d.kind==='scale'&&d.sourceRevision===step.revision&&nodes.some(n=>n.id===d.nodeId)).at(-1),active=nodes.some(n=>n.id===docs.activeNodeId)?docs.activeNodeId:null,nodeId=active||current?.nodeId||nodes[0]?.id;
 if(!nodeId)throw Error('请先在步骤一选择工艺模块');const result={};for(const kind of both?['proposal','scale']:['scale']){result[kind]=docs.exports.filter(d=>d.kind===kind&&d.sourceRevision===step.revision&&d.nodeId===nodeId).at(-1)||await api(base+'/step-one/documents/export',{kind,expectedRevision:step.revision,originalSheetsOnly:true,nodeId});}return result;
}
