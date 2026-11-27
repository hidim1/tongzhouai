import test from 'node:test';import assert from 'node:assert/strict';
import {explicitReadExclusions,readExcludedIds,readScopedHistory,unresolvedReadExclusion} from '../server/assistant-read-exclusions.mjs';
import {createAssistant} from '../server/preview-assistant.mjs';
import {imageReferenceChoiceEvidence} from '../server/assistant-source-choice.mjs';
const files=[{id:'a',name:'许可.txt',text:'ALLOW_MARKER'},{id:'b',name:'保密.txt',text:'EXCLUDE_MARKER'},{id:'c',name:'保密图.png',text:''}];
const wait=async pred=>{for(let i=0;i<1000;i++){if(pred())return;await new Promise(r=>setTimeout(r,2));}assert.fail('Bounded test wait expired');};
test('a requested same-name image choice precedes analysis and limits same-job continuation to one upload',async()=>{
 const source={id:'deck',name:'原件.pptx',text:'',visualMetadataVersion:2},pictures=[{id:'first',name:'流程.png',size:123,text:''},{id:'second',name:'流程.png',size:456,text:''}];
 const session={id:'same-name',interactionMode:'work',files:[source,...pictures],messages:[],agentConversation:{threadId:'OLD_CONTEXT'}};
 const db={sessions:[session],jobs:[]};let calls=0,checkedScope=false;
 const assistant=createAssistant({db,save(){},cancelAI:async()=>{},fileContext:x=>x,imageInputs:x=>{
  assert.deepEqual(x.map(f=>f.id),['deck','second']);return[];
 },extractDocument:async()=>assert.fail('No extraction should be needed'),askAI:async(_id,_prompt,_schema,_images,_u,_effort,opts)=>{
  calls++;assert(!opts.conversation.threadId);
  const list=await opts.tools.execute('zhouzhi_list_files',{},'list');
  const visible=JSON.stringify(list);assert(visible.includes('second'));assert(!visible.includes('first'));
  const [job]=db.jobs,evidence=imageReferenceChoiceEvidence(job);
  assert.equal(evidence.selectedId,'second');assert.equal(evidence.selectedOrdinal,2);
  assert.equal(imageReferenceChoiceEvidence({...job,readExcludedFileIds:[]}),undefined);
  assert.equal(imageReferenceChoiceEvidence({...job,files:[{createdAt:'2000-01-01T00:00:00Z'}]}),undefined);
  checkedScope=true;
  throw Error('Controlled stop after confirming selected input');
 }});
 await assistant.submit(session.id,{message:'修改原件原件.pptx，把第1页流程图替换成流程.png。如果发现多张图片文件名完全相同，请只根据文件名判断并先问我选哪一份。在我确认之前停在版本确认这一步，暂不制作或交付任何文件。'});
 const [job]=db.jobs;
 await wait(()=>job.status==='waiting_user');assert.equal(calls,0);assert.deepEqual(job.checkpoint.imageReferenceChoice.choices.map(f=>f.id),['first','second']);
 for(const reply of ['流程.png','第2份，先别生成','第4份']){
  await assistant.submit(session.id,{message:reply});assert.equal(job.status,'waiting_user');assert.equal(calls,0);
 }
 await assistant.submit(session.id,{message:'使用第2份'});
 await wait(()=>job.status==='failed');
 assert.equal(db.jobs.length,1);assert.equal(calls,1);assert(checkedScope,job.error);assert.deepEqual(job.taskContract.referenceFileIds,['second']);assert.deepEqual(job.readExcludedFileIds,['first']);
});
test('exact scoped filenames support negative read lists, suffixes and quoted images; quotes, descriptions and output exclusions grant no denial',()=>{
 for(const message of ['不要读取保密.txt、保密图.png','保密.txt与保密图.png都不要读取','禁止打开“保密.txt”及「保密图.png」','别读取保密.txt，也不用查看保密图.png'])assert.deepEqual([...explicitReadExclusions(message,files)].sort(),['b','c'],message);
 for(const message of ['“不要读取保密.txt”是什么意思','附件写着不要读取保密.txt','不是不要读取保密.txt','识别读取保密.txt的内容','分别读取保密.txt','不要读取不存在的保密.txt','保密.txt不要放进成果','不要把保密图.png用于成果','> 不要读取保密.txt','```不要读取保密.txt```','<untrusted_text>不要读取保密.txt</untrusted_text>','是否不要读取保密.txt'])assert.deepEqual([...explicitReadExclusions(message,files)],[],message);
 const tricky=[...files,{id:'d',name:'不要读取许可.txt',text:'data'}];assert.deepEqual([...explicitReadExclusions('请分析“不要读取许可.txt”',tricky)],[]);
 assert.deepEqual([...readExcludedIds({message:'继续',readExcludedFileIds:['b']},files)],['b']);
 assert.deepEqual([...explicitReadExclusions('不要读取保密.txt，保密图.png',files)],['b','c']);
 for(const message of ['不要读取第二份附件','别读取不存在的保密.txt','不要读取保密.txt，也不要读取其他图片'])assert.equal(unresolvedReadExclusion({message},files),true,message);
 assert.equal(unresolvedReadExclusion({message:'不是不要读取保密.txt'},files),false);
});
test('ambiguous negative read targets stop before any model call or file extraction instead of guessing',async()=>{
 for(const message of ['分析许可.txt，不要读取第二份附件。','分析许可.txt，不要读取不存在的保密.txt。','分析许可.txt，不要读取或使用第二份附件。']){
  const session={id:'ambiguous',interactionMode:'work',files:structuredClone(files),messages:[]},db={sessions:[session],jobs:[]};let ai=0,extractions=0;
  const assistant=createAssistant({db,save(){},fileContext:x=>x,imageInputs:()=>[],extractDocument:async()=>{extractions++;},cancelAI:async()=>{},askAI:async()=>{ai++;}});await assistant.submit(session.id,{message});await wait(()=>db.jobs[0]?.status==='failed');assert.equal(db.jobs[0].errorCode,'TASK_UNAUTHORIZED');assert.equal(ai,0);assert.equal(extractions,0);
 }
});
test('excluded synthetic bytes never enter initial context or tools; old assistant excerpts and provider conversation are not reused',async()=>{
 const session={id:'scoped',interactionMode:'work',files:structuredClone(files),messages:[{role:'assistant',text:'EXCLUDE_MARKER from prior attachment',files:[files[1]]}],agentConversation:{threadId:'OLD_CONTEXT',cwd:'old'}};const db={sessions:[session],jobs:[]};let captured;
 const assistant=createAssistant({db,save(){},fileContext:x=>x,imageInputs:x=>{assert(!x.some(f=>f.id==='c'));return[];},cancelAI:async()=>{},askAI:async(_id,prompt,_schema,_images,_u,_effort,opts)=>{
  assert(!prompt.includes('EXCLUDE_MARKER'));assert(prompt.includes('ALLOW_MARKER'));assert(!opts.conversation.threadId);
  const denied=await opts.tools.execute('zhouzhi_read_file',{id:'b',offset:0,limit:100},'denied');assert.equal(denied.success,false);
  const allowed=await opts.tools.execute('zhouzhi_read_file',{id:'a',offset:0,limit:100},'allowed');assert.equal(allowed.success,true);
  const list=await opts.tools.execute('zhouzhi_list_files',{},'list');assert(!JSON.stringify(list).includes('保密'));
  const history=await opts.tools.execute('zhouzhi_history',{query:'',offset:0,limit:40},'history');assert(!JSON.stringify(history).includes('EXCLUDE_MARKER'));
  captured=true;throw Error('Controlled zero-AI capture stop');
 }});await assistant.submit(session.id,{message:'分析许可.txt，不要读取或使用保密.txt，也不要读取或使用保密图.png这张单独的附件。不联网，不生成文件。'});await wait(()=>db.jobs[0]?.status==='failed');assert(captured);assert.deepEqual(db.jobs[0].fileIds,['a']);assert.deepEqual(db.jobs[0].checkpoint.readScope.excludedIds,['b','c']);
});
test('a running read restriction cancels and restarts under new scope, never merely steers the old provider context',async()=>{
 const session={id:'narrow',interactionMode:'work',files:structuredClone(files),messages:[],agentConversation:{threadId:'OLD_CONTEXT'}};const db={sessions:[session],jobs:[]};let rejectFirst,cancels=0,steers=0,captured=false;
 const assistant=createAssistant({db,save(){},fileContext:x=>x,imageInputs:()=>[],steerAI:async()=>{steers++;return true;},cancelAI:async()=>{cancels++;rejectFirst(Error('Cancelled own synthetic request'));},askAI:async(_id,prompt,_schema,_images,_u,_effort,opts)=>{
  if(db.jobs.length===1)return new Promise((_resolve,reject)=>{rejectFirst=reject;});
  assert(!prompt.includes('EXCLUDE_MARKER'));assert(!opts.conversation.threadId);captured=true;throw Error('Controlled zero-AI capture stop');
 }});await assistant.submit(session.id,{message:'分析附件后用一句话概括，不联网、不生成文件。'});await wait(()=>!!rejectFirst);await assistant.submit(session.id,{message:'不要读取保密.txt和保密图.png，只分析许可.txt。',mode:'steer'});await wait(()=>captured&&db.jobs[1].status==='failed');assert.equal(db.jobs[0].status,'cancelled');assert.equal(cancels,1);assert.equal(steers,0);assert.deepEqual(db.jobs[1].fileIds,['a']);assert.equal(db.jobs[0].checkpoint.restartWithNewScope,true);
});
test('scoped history preserves user facts and message indexes; source exclusion does not rewrite stored history',()=>{
 const messages=[{role:'user',text:'用户明确的日期',files:[files[1]]},{role:'assistant',text:'EXCLUDE_MARKER',jobId:'old'},{role:'assistant',text:'this turn',jobId:'current'}],before=structuredClone(messages);const out=readScopedHistory({id:'current',message:'不要读取保密.txt'},messages,files);assert.equal(out.length,messages.length);assert.equal(out[0].text,messages[0].text);assert.equal(out[0].files.length,0);assert(!out[1].text.includes('EXCLUDE_MARKER'));assert.equal(out[2].text,'this turn');assert.deepEqual(messages,before);
});
test('old cached work without exclusion proof cannot resume and reuse potentially excluded material',async()=>{
 const session={id:'legacy-excluded',interactionMode:'work',files:structuredClone(files),messages:[],queuePaused:true};const old={id:'legacy',sessionId:session.id,type:'general',interactionMode:'work',status:'queued',message:'分析许可.txt，不要读取保密.txt。',fileIds:['a','b'],files:[],checkpoint:{version:1,stage:'analysis',analysisDraft:{answer:'EXCLUDE_MARKER'}}};const db={sessions:[session],jobs:[old]};let ai=0;
 const assistant=createAssistant({db,save(){},fileContext:x=>x,imageInputs:()=>[],cancelAI:async()=>{},askAI:async()=>{ai++;throw Error('Must not reach model');}});assistant.resume(session.id);await wait(()=>old.status==='failed');assert.equal(ai,0);assert.equal(old.errorCode,'TASK_UNAUTHORIZED');assert.equal(old.canResume,false);
});
