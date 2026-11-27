import test from 'node:test';import assert from 'node:assert/strict';
import {normalizeEmptyArtifactSlots} from '../server/assistant-artifact-slots.mjs';

test('recognizes only the exact empty reference to a verified native PPT edit',()=>{
 const id='job-structure-verified',sourceId='source-pptx',sourceSha256='a'.repeat(64);
 const file={id,parentId:sourceId,name:'R4修订.pptx'};
 const proof={artifactId:id,format:'pptx',sourceId,sourceSha256,outputSha256:'b'.repeat(64),nativeEditVerified:true,allPagesReviewed:true};
 const job={id:'job',deliveryFormats:['pptx'],files:[file],checkpoint:{nativeEditSources:{[sourceId]:{sha256:sourceSha256}},contentChecks:{[id]:proof}}};
 const slot={title:file.name,format:'pptx',body:'',columns:[],rows:[],presentation:null};
 const draft={answer:'已另存',files:[slot]};
 const normalized=normalizeEmptyArtifactSlots(job,draft);
 assert.deepEqual(normalized.draft,{answer:draft.answer,files:[]});
 assert.equal(normalized.removed[0].reason,'verified_native_presentation_reference');
 for(const [candidate,result] of [
  [job,{files:[{...slot,title:'另一份.pptx'}]}],
  [job,{files:[{...slot,presentation:{slides:[]}}]}],
  [job,{files:[{...slot,body:'保留这份规划'}]}],
  [job,{files:[slot,slot]}],
  [{...job,files:[{...file,id:'job-generated'}]},draft],
  [{...job,checkpoint:{...job.checkpoint,nextFileIndex:1}},draft],
  [{...job,checkpoint:{...job.checkpoint,contentChecks:{[id]:{...proof,allPagesReviewed:false}}}},draft],
  [{...job,checkpoint:{...job.checkpoint,nativeEditSources:{}}},draft],
 ]) assert.equal(normalizeEmptyArtifactSlots(candidate,result).draft,result);
});
const word={format:'docx',title:'执行单',body:'48人，已知4080元',columns:[],rows:[],presentation:null,workbook:null},sheet={format:'xlsx',title:'预算',body:'交通未知',columns:[],rows:[],presentation:null,workbook:{sheets:[{name:'预算',rows:[[48,60]]}]}},empty={format:'docx',title:'',body:'',columns:[],rows:[],presentation:null,workbook:null};
const job={message:'先核对，再制作Excel预算和一页Word执行单。',deliveryFormats:['docx','xlsx'],guidance:[{message:'采用48人，继续制作两份文件。'}]};
test('明确两份且两种格式实质规划齐全时移除末尾完全空白多余占位，保留原数据与索引',()=>{
 const raw={answer:'已制作两份',files:[structuredClone(word),structuredClone(sheet),structuredClone(empty)]};const before=structuredClone(raw),n=normalizeEmptyArtifactSlots(job,raw);assert.equal(n.removed.length,1);assert.equal(n.removed[0].index,2);assert.deepEqual(n.draft.files,[word,sheet]);assert.deepEqual(raw,before);assert.deepEqual(normalizeEmptyArtifactSlots(job,n.draft).removed,[]);
});
test('所需文件为空、具名空稿、非末尾空项、数量不明或更多同格式成果不能被丢弃',()=>{
 for(const [j,files] of [[job,[word,empty]],[job,[word,sheet,{...empty,title:'第三份执行单'}]],[job,[word,empty,sheet]],[{...job,guidance:[]},[word,sheet,empty]],[{...job,guidance:[{message:'请制作三份文件'}]},[word,sheet,empty]],[{...job,message:'制作两份Word和Excel预算，提供两份文件。'},[word,sheet,empty]],[{...job,editOnly:true},[word,sheet,empty]],[{...job,message:'把两份资料分别制作两份文件'},[word,sheet,empty]],[job,[word,sheet,{...empty,workbook:{sheets:[]}}]]]){const d={files};assert.equal(normalizeEmptyArtifactSlots(j,d).draft,d);assert.deepEqual(normalizeEmptyArtifactSlots(j,d).removed,[]);}
});
