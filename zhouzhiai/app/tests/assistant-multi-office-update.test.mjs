import test from 'node:test';import assert from 'node:assert/strict';
import {taskContract} from '../server/assistant-task-contract.mjs';
const attachments=[{id:'excel',name:'合成版本与金额核对.xlsx'},{id:'ppt',name:'批准V3流程与金额核对.pptx'}];
test('preserving an input image does not authorize editing another file',()=>{
 const image={id:'img',name:'流程图.png'};
 const create=taskContract('用流程图.png制作一页Word和PDF。图片不能裁剪、重画或替换。',[],{attachments:[image]});
 assert.equal(create.mode,'create');assert.equal(create.sourceSelectionRequired,false);assert.deepEqual(create.formats.sort(),['docx','pdf']);
 const edit=taskContract('修改批准V3流程与金额核对.pptx里的图注。图片不能裁剪、重画或替换。',[],{attachments:[...attachments,image]});
 assert.equal(edit.mode,'edit');assert.deepEqual(edit.sourceFileIds,['ppt']);
});
test('an explicitly designated latest delivered PPT is the only original for a native change back',()=>{
 const img={id:'img',name:'批准R4.png'},old={id:'uploaded',name:'上传原件.pptx'};
 const history=[{role:'assistant',files:[{id:'older',name:'第一次.pptx'}]},{role:'assistant',files:[{id:'latest',name:'刚交付的.pptx'},{id:'xlsx',name:'核对.xlsx'}]},{role:'assistant',text:'普通答复，无附件'}];
 const message='以上一轮刚交付的R5 PPT为原件，再另存一个PPT版本。把第1页流程图换回批准R4.png，图注里的R5改回R4。其余内容保持原样。';
 const c=taskContract(message,history,{attachments:[img,old]});
 assert.equal(c.mode,'edit');assert.equal(c.editOnly,true);
 assert.deepEqual(c.sourceFileIds,['latest']);assert.deepEqual(c.referenceFileIds,['img']);
 assert.deepEqual(c.sourceCandidateIds,['latest']);assert.equal(c.sourceSelectionRequired,false);
 for(const h of [[],[...history,{role:'assistant',files:[{id:'word',name:'另一个.docx'}]}],[...history,{role:'assistant',files:[{id:'a',name:'A.pptx'},{id:'b',name:'B.pptx'}]}]]){
  const missing=taskContract(message,h,{attachments:[img,old]});
  assert.equal(missing.editOnly,true);assert.equal(missing.sourceSelectionRequired,true);assert.deepEqual(missing.sourceFileIds,[]);
 }
});
test('native Excel/PPT update with output noun 修订版 does not become first-format whole-file polishing',()=>{
 for(const ending of ['各另存一份修订版','只交付这两份修订文件','输出两份修订稿','分别另存 Excel 和 PPT 两份修订版']){
  const text=`请更新合成版本与金额核对.xlsx和批准V3流程与金额核对.pptx：A-03数量改为3，金额及合计同步更新，${ending}。只做原生局部修改，原件和其余版式不变，不得重建。`;
  const c=taskContract(text,[],{attachments});assert.equal(c.mode,'edit');assert.equal(c.editOnly,true);assert.deepEqual([...c.formats].sort(),['pptx','xlsx']);assert.deepEqual(c.sourceFileIds.sort(),['excel','ppt']);assert.equal(c.sourceSelectionRequired,false);assert.equal(c.fileOperation,undefined);
 }
});
test('revision words inside actual uploaded or prior output filenames are opaque, not polishing verbs or first-format selectors',()=>{
 const files=[{id:'excel2',name:'合成金额核对_修订版.xlsx'},{id:'ppt2',name:'批准V3_修订版.pptx'}],text='请更新合成金额核对_修订版.xlsx和批准V3_修订版.pptx，数量改为4，合计同步更新。只做原生局部修改，原件和其他格式不变，不得重建。';
 for(const [history,attachments]of [[[],files],[[{role:'assistant',text:'已交付',files}],[]]]){const c=taskContract(text,history,{attachments});assert.equal(c.fileOperation,undefined);assert.deepEqual(c.formats.sort(),['pptx','xlsx']);assert.deepEqual(c.sourceFileIds.sort(),['excel2','ppt2']);}
 const c=taskContract('请翻译中文_修订版.docx成英文。',[],{attachments:[{id:'d',name:'中文_修订版.docx'}]});assert.equal(c.fileOperation.kind,'translate');
});
test('real revision, proofreading and translation requests retain their existing file-operation contracts',()=>{
 for(const [text,kind] of [['请修订这份Word文件，并另存修订版。','polish'],['请润色并修改这份Word文件。','polish'],['请校对并修改这份Word文件。','proofread'],['请翻译这份Word文件并修改错误。','translate']]){
  const c=taskContract(text,[],{attachments:[{id:'doc',name:'原件.docx'}]});assert.equal(c.fileOperation.kind,kind,text);assert.deepEqual(c.sourceFileIds,['doc']);
 }
});
