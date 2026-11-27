import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {createHash} from 'node:crypto';
import {assertEditedWordPdfSource,editedWordPdfAuthorized} from '../server/assistant-pdf-export.mjs';
import {createAssistantTools} from '../server/assistant-tools.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex');
test('原件编辑和PDF组合暴露导出工具，但只改Word的任务不获得PDF权限',()=>{
 const source={id:'s',name:'original.docx'},session={files:[source],messages:[]};
 for(const formats of [['docx','pdf'],['docx']]){const job={id:'j',status:'running',editOnly:true,deliveryFormats:formats,fileIds:['s'],files:[],checkpoint:{},taskContract:{mode:'edit',sourceFileIds:['s']}};const tools=createAssistantTools({job,session,save(){}});assert.equal(tools.definitions.some(t=>t.name==='zhouzhi_export_pdf'),formats.includes('pdf'));}
});
test('编辑后PDF只接受本任务已检查的真实Word后代，原件、参考、伪造或变化均被拒绝',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'zhouzhi-edit-pdf-proof-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 // Bytes test provenance/hash authorization only; actual Office conversion is
 // exercised by the fresh end-to-end synthetic DOCX/PDF acceptance task.
 const source={id:'s',name:'original.docx',path:path.join(dir,'source.docx')},output={id:'j-edit-verified',name:'edited.docx',path:path.join(dir,'edited.docx'),parentId:'s'};fs.writeFileSync(source.path,'original synthetic bytes');fs.writeFileSync(output.path,'edited synthetic bytes');
 const job={id:'j',editOnly:true,deliveryFormats:['docx','pdf'],taskContract:{mode:'edit',sourceFileIds:['s'],referenceFileIds:['ref']},files:[output],checkpoint:{nativeEditSources:{s:{sha256:sha(fs.readFileSync(source.path))}},contentChecks:{[output.id]:{artifactId:output.id,format:'docx',nativeEditVerified:true,allPagesReviewed:true,sourceId:'s',sourceSha256:sha(fs.readFileSync(source.path)),outputSha256:sha(fs.readFileSync(output.path))}}}};
 assert.equal(editedWordPdfAuthorized(job),true);assert.doesNotThrow(()=>assertEditedWordPdfSource(job,output,[source,output]));
 for(const f of [source,{...output,id:'foreign-edit-x'},{...output,id:'ref'}])assert.throws(()=>assertEditedWordPdfSource(job,f,[source,output]));
 const bad=structuredClone(job);bad.checkpoint.contentChecks[output.id].allPagesReviewed=false;assert.throws(()=>assertEditedWordPdfSource(bad,output,[source,output]));
 fs.appendFileSync(source.path,'changed');assert.throws(()=>assertEditedWordPdfSource(job,output,[source,output]),e=>e.code==='TASK_SOURCE_CHANGED');
 fs.writeFileSync(source.path,'original synthetic bytes');fs.appendFileSync(output.path,'changed');assert.throws(()=>assertEditedWordPdfSource(job,output,[source,output]),e=>e.code==='TASK_SOURCE_CHANGED');
});
