import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import path from 'node:path';import os from 'node:os';
import {recognizePages} from '../server/assistant-ocr.mjs';import {createAssistantTools} from '../server/assistant-tools.mjs';
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return{promise,resolve};};
const pages=indices=>({pages:indices.map(page=>({page,text:'Synthetic page '+page,tables:[[['Pressure','0.32 MPa']]],uncertain:['Synthetic uncertain number']}))});
const indices=prompt=>JSON.parse(prompt.match(/(\[[0-9,]+\])$/)[1]);
async function fixture(t,pdf=false){
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'zhouzhi-ocr-concurrent-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));const file={id:'source',name:pdf?'three.pdf':'scan.png',path:path.join(dir,pdf?'three.pdf':'scan.png')};
 if(!pdf){await fs.writeFile(file.path,'Synthetic image bytes; scripted OCR only');return{dir,file};}
 const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R 4 0 R 5 0 R] /Count 3 >>',...[3,4,5].map(()=> '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 400] /Contents 6 0 R >>'),'<< /Length 0 >>\nstream\n\nendstream'];let body='%PDF-1.4\n';const offsets=[0];objects.forEach((o,i)=>{offsets.push(Buffer.byteLength(body));body+=(i+1)+' 0 obj\n'+o+'\nendobj\n';});const x=Buffer.byteLength(body);body+='xref\n0 7\n0000000000 65535 f \n'+offsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size 7 /Root 1 0 R >>\nstartxref\n'+x+'\n%%EOF';await fs.writeFile(file.path,body);return{dir,file};
}
test('同一任务同一取消范围的完全重复图片识别只调用一次，结果副本不能修改缓存',async t=>{
 const {dir,file}=await fixture(t),gate=deferred();let calls=0,saves=0;const o={id:'same-job',buildDir:dir,cancelled:()=>false,save:()=>saves++,askAI:async()=>{calls++;await gate.promise;return pages([1]);}};
 const first=recognizePages(file,{startPage:1,pageCount:1},o),second=recognizePages(file,{startPage:1,pageCount:1},o);assert.equal(calls,1);gate.resolve();const [a,b]=await Promise.all([first,second]);assert.equal(saves,1);assert.equal(a.complete,true);assert.equal(b.complete,true);a.pages[0].text='mutated';a.pages[0].tables[0][0][0]='mutated';assert.equal(b.pages[0].text,'Synthetic page 1');assert.equal(file.ocr.pages[1].tables[0][0][0],'Pressure');await recognizePages(file,{startPage:1,pageCount:1},o);assert.equal(calls,1);
});
test('真实三页PDF的1-2与2-3并发范围每页只识别一次，图片顺序与各自返回范围保持一致',async t=>{
 const {dir,file}=await fixture(t,true),ready=deferred(),gate=deferred(),calls=[],o={id:'overlap',buildDir:dir,cancelled:()=>false,askAI:async(_id,p,_s,images)=>{const n=indices(p);assert.equal(images.length,n.length);calls.push(n);if(calls.length===2)ready.resolve();await gate.promise;return pages(n);}};
 const a=recognizePages(file,{startPage:1,pageCount:2},o),b=recognizePages(file,{startPage:2,pageCount:2},o);await ready.promise;assert.deepEqual(calls.flat().sort(),[1,2,3]);gate.resolve();const [one,two]=await Promise.all([a,b]);assert.deepEqual(one.pages.map(p=>p.page),[1,2]);assert.deepEqual(two.pages.map(p=>p.page),[2,3]);assert.deepEqual(Object.keys(file.ocr.pages).sort(),['1','2','3']);assert.equal(two.pages[0].tables[0][0][1],'0.32 MPa');assert.deepEqual(two.pages[0].uncertain,['Synthetic uncertain number']);
});
test('同范围取消不提交缓存，运行中失败清理后允许新的有效识别，不留下永远待完成页',async t=>{
 const {dir,file}=await fixture(t),gate=deferred();let stopped=false,calls=0,saves=0;const o={id:'cancel',buildDir:dir,cancelled:()=>stopped,save:()=>saves++,askAI:async()=>{calls++;await gate.promise;return pages([1]);}};
 const a=recognizePages(file,{startPage:1,pageCount:1},o),b=recognizePages(file,{startPage:1,pageCount:1},o);stopped=true;gate.resolve();const outcomes=await Promise.allSettled([a,b]);assert.ok(outcomes.every(r=>r.status==='rejected'&&/停止/.test(r.reason.message)));assert.equal(file.ocr,undefined);assert.equal(saves,0);stopped=false;assert.equal((await recognizePages(file,{startPage:1,pageCount:1},o)).complete,true);assert.equal(calls,2);
});
test('不同取消范围不共享运行中识别，停止首个请求不毒化另一个；不同任务或来源对象也不共享',async t=>{
 for(const mode of ['cancellation','job','file','reviewer']){const {dir,file}=await fixture(t),gate=deferred();let stopped=false,calls=0;const cancelled=()=>false,askAI=async()=>{calls++;await gate.promise;return pages([1]);},o={id:'one',buildDir:dir,cancelled:mode==='cancellation'?()=>stopped:cancelled,askAI};
  const secondOptions={...o,...(mode==='cancellation'?{cancelled}:mode==='job'?{id:'two'}:mode==='reviewer'?{askAI:async(...args)=>askAI(...args)}:{})};const a=recognizePages(file,{startPage:1,pageCount:1},o),b=recognizePages(mode==='file'?{...file}:file,{startPage:1,pageCount:1},secondOptions);assert.equal(calls,2,mode);stopped=true;gate.resolve();const result=await Promise.allSettled([a,b]);assert.equal(result[1].status,'fulfilled',mode);assert.equal(result[0].status,mode==='cancellation'?'rejected':'fulfilled',mode);assert.equal(calls,2);
 }
});
test('共享期间原件变化，全部请求拒绝旧文字；错误页码结果不污染缓存且失败后可重新识别',async t=>{
 for(const mode of ['source','malformed','upstream']){const {dir,file}=await fixture(t),gate=deferred();let calls=0;const original=await fs.readFile(file.path),o={id:'bad',buildDir:dir,cancelled:()=>false,askAI:async()=>{calls++;await gate.promise;if(mode==='upstream'&&calls===1)throw Error('Synthetic recognition service unavailable');return pages(mode==='malformed'&&calls===1?[2]:[1]);}};
  const a=recognizePages(file,{startPage:1,pageCount:1},o),b=recognizePages(file,{startPage:1,pageCount:1},o);if(mode==='source')await fs.appendFile(file.path,'changed');gate.resolve();const result=await Promise.allSettled([a,b]);assert.ok(result.every(r=>r.status==='rejected'));if(mode==='source')assert.ok(result.every(r=>r.reason.code==='TASK_SOURCE_CHANGED'));assert.equal(file.ocr,undefined);assert.equal(calls,1);await fs.writeFile(file.path,original);assert.equal((await recognizePages(file,{startPage:1,pageCount:1},o)).complete,true);assert.equal(calls,2);
 }
});
test('PDF末页裁切会释放不存在的预约页，等待者不悬挂也不伪造完整页',async t=>{
 const {dir,file}=await fixture(t,true),started=deferred(),gate=deferred();let calls=0;const o={id:'clipped',buildDir:dir,cancelled:()=>false,askAI:async(_id,p)=>{calls++;started.resolve();await gate.promise;return pages(indices(p));}};
 const a=recognizePages(file,{startPage:1,pageCount:5},o);await started.promise;const b=recognizePages(file,{startPage:2,pageCount:4},o);gate.resolve();const [one,two]=await Promise.all([a,b]);assert.equal(calls,1);assert.equal(one.endPage,3);assert.equal(two.endPage,3);assert.deepEqual(two.pages.map(p=>p.page),[2,3]);assert.equal(one.complete,true);await assert.rejects(recognizePages(file,{startPage:4,pageCount:1},o),/不存在/);assert.equal(calls,1);
});
test('真实任务工具并发记录两条读取回执但只识别一次；无授权来源不参与共享或扩大覆盖',async t=>{
 const {file}=await fixture(t),gate=deferred(),job={id:'j',status:'running',fileIds:[file.id],files:[],checkpoint:{}};let calls=0;const tools=createAssistantTools({job,session:{files:[file],messages:[]},save(){},askAI:async()=>{calls++;await gate.promise;return pages([1]);}}),args={id:file.id,startPage:1,pageCount:1};
 const a=tools.execute('zhouzhi_ocr_file',args,'first'),b=tools.execute('zhouzhi_ocr_file',args,'second');assert.equal(calls,1);gate.resolve();const result=await Promise.all([a,b]);assert.ok(result.every(r=>r.success));assert.equal(job.checkpoint.toolReceipts.length,2);assert.deepEqual(job.checkpoint.pageCoverage[file.id].pages,[1]);assert.equal(job.checkpoint.pageCoverage[file.id].complete,true);assert.equal((await tools.execute('zhouzhi_ocr_file',{...args,id:'foreign'},'foreign')).success,false);assert.equal(calls,1);
});
