import test from'node:test';import assert from'node:assert/strict';import{prepareProjectDocuments}from'../src/project-step-documents.mjs';
const step={confirmed:true,revision:4,draft:{processRoutes:{nodes:[{id:'one',type:'卷式纳滤'},{id:'two',type:'卷式反渗透'}]}}};
test('步骤二让服务端按当前明细校验复用，两表使用同一节点和版本',async()=>{
 const posts=[],docs={exports:[{id:'old',kind:'scale',sourceRevision:3,nodeId:'one'},{id:'current',kind:'scale',sourceRevision:4,nodeId:'two'}]};
 const api=async(path,body)=>{
  if(!body)return path.endsWith('step-one')?step:docs;
  assert.ok(path.endsWith('/documents/export'));posts.push(body);
  return body.kind==='scale'?{id:'current',duplicate:true}:{id:'proposal-new'};
 };
 const result=await prepareProjectDocuments(api,'project-a',{both:true});
 assert.equal(result.scale.id,'current');assert.equal(result.proposal.id,'proposal-new');
 await prepareProjectDocuments(api,'project-a');
 assert.deepEqual(posts,['proposal','scale','scale'].map(kind=>({kind,expectedRevision:4,originalSheetsOnly:true,nodeId:'two'})));
});
test('未确认时不导出、不发AI任务；缺当前规模表时仅生成所需规模表',async()=>{let writes=0;await assert.rejects(prepareProjectDocuments(async()=>({...step,confirmed:false}),'project-a'),/确认步骤一/);const result=await prepareProjectDocuments(async(path,body)=>{if(body){writes++;assert.equal(body.kind,'scale');assert.equal(body.nodeId,'one');return{id:'new-scale'};}return path.endsWith('step-one')?step:{exports:[]};},'project-a');assert.equal(writes,1);assert.equal(result.scale.id,'new-scale');});
test('重复导出缓存A后明确选择A，不被较晚的B文件覆盖；只复用同节点同版本两表',async()=>{
 const docs={activeNodeId:'one',exports:[{id:'a-scale',kind:'scale',sourceRevision:4,nodeId:'one'},{id:'a-proposal',kind:'proposal',sourceRevision:4,nodeId:'one'},{id:'b-scale',kind:'scale',sourceRevision:4,nodeId:'two'}]};
 const requests=[];
 const result=await prepareProjectDocuments(async(path,body)=>{
  if(!body)return path.endsWith('step-one')?step:docs;
  assert.equal(body.nodeId,'one');assert.equal(body.expectedRevision,4);requests.push(body.kind);
  return {...docs.exports.find(d=>d.kind===body.kind&&d.nodeId===body.nodeId),duplicate:true};
 },'project-a',{both:true});
 assert.equal(result.scale.id,'a-scale');assert.equal(result.proposal.id,'a-proposal');
 assert.deepEqual(requests,['proposal','scale']);assert.equal(docs.exports.length,3);
 docs.exports=docs.exports.filter(d=>d.nodeId==='two');const created=await prepareProjectDocuments(async(path,body)=>{if(body){assert.equal(body.nodeId,'one');return{id:body.kind+'-one',...body};}return path.endsWith('step-one')?step:docs;},'project-a',{both:true});assert.equal(created.scale.nodeId,'one');assert.equal(created.proposal.nodeId,'one');
});
