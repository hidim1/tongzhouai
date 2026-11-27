import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import path from 'node:path';import os from 'node:os';
import {recognizePages,ocrSourceSignature} from '../server/assistant-ocr.mjs';import {createAssistantTools} from '../server/assistant-tools.mjs';
test('指定扫描页完成与全文件OCR覆盖独立；缓存不扩张页面或全文读取证据',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'zhouzhi-ocr-range-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));const file={id:'source',name:'hybrid.pdf',path:path.join(dir,'hybrid.pdf')};
 // This test exercises saved OCR receipts only; rendering and recognition are
 // independently exercised by assistant-ocr-concurrency.test.mjs.
 await fs.writeFile(file.path,'synthetic immutable source bytes');const signature=ocrSourceSignature(file);file.ocr={signature,totalPages:12,pages:{7:{page:7,text:'7000 g SCAN-07-731',tables:[],uncertain:[]}}};let calls=0;const askAI=async()=>{calls++;throw Error('unexpected recognition');},opts={id:'j',buildDir:dir,askAI};
 const result=await recognizePages(file,{startPage:7,pageCount:1},opts);assert.equal(result.complete,false);assert.equal(result.nextPage,8);assert.deepEqual(result.requestedRange,{startPage:7,endPage:7,pages:[7],complete:true});assert.deepEqual(Object.keys(file.ocr.pages),['7']);result.requestedRange.pages.push(8);assert.deepEqual(Object.keys(file.ocr.pages),['7']);assert.equal(calls,0);
 const job={id:'j',status:'running',fileIds:[file.id],files:[],checkpoint:{}},tools=createAssistantTools({session:{files:[file],messages:[]},job,save(){},askAI});const receipt=await tools.execute('zhouzhi_ocr_file',{id:'source',startPage:7,pageCount:1},'partial');assert.equal(receipt.success,true);assert.deepEqual(job.checkpoint.pageCoverage.source,{total:12,pages:[7],complete:false});assert.equal(job.checkpoint.readCoverage?.source?.complete,undefined);assert.equal(calls,0);
 await fs.appendFile(file.path,'changed');const changed=await tools.execute('zhouzhi_ocr_file',{id:'source',startPage:7,pageCount:1},'changed');assert.equal(changed.success,false);assert.match(JSON.stringify(changed),/TASK_SOURCE_CHANGED/);assert.equal(calls,0);
});
