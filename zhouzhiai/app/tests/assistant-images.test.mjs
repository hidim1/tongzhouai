import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
const data=fs.mkdtempSync(path.join(os.tmpdir(),'zhouzhi-images-'));process.env.TONGZHOU_DATA_DIR=data;
const {imageIntent,createImage}=await import('../server/assistant-images.mjs');
const {createAssistantTools}=await import('../server/assistant-tools.mjs');const {createAssistant}=await import('./helpers/assistant-artifact-storage.mjs');
test.after(()=>fs.rmSync(data,{recursive:true,force:true}));
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=','base64');
const args={slot:1,title:'蓝色小舟',prompt:'一只蓝色小舟，白色背景。',referenceIds:[],useBrandLogo:false,layout:'square'};
test('原插图不能重画或禁止重绘不是新增图片授权，独立的新图指令仍有效',()=>{
 for(const message of ['把Word翻译成英文。原插图原始字节复用，不能重画。','保留原图，不得重绘','原始图片不可以重新绘制','沿用插图，禁止重画'])for(const hasImages of [false,true])assert.equal(imageIntent(message,hasImages),false,message);
 assert.equal(imageIntent('原插图不能重画。另生成一张独立海报'),true);
 assert.equal(imageIntent('不能重画原图，另外画一张新的插画'),true);
});
test('顿号连接的明确不生图要求不会把素材权限问题误送到工作模式',()=>{
 for(const text of ['我没上传文件时，你能直接检索我其他账号素材库里的照片吗？只说明当前能实际访问的范围，不生成文件、不生成图片。','只说明素材范围，不生成图片、不生成文件。','不生成文件、不生成图片','不要生图、只告诉我素材来源'])for(const hasImages of [false,true])assert.equal(imageIntent(text,hasImages),false,text);
 assert.equal(imageIntent('生成一张海报，内容包含文件、图片等办公元素'),true);
 assert.equal(imageIntent('不要生图教程，给我一张舟知海报'),true);
});
test('画面、画布、画质等名词和保留画面要求不是画图动作；明确创作和改图仍有效',()=>{
 for(const message of ['所有页面的画面、第1和第3页备注都保持不变','画布大小保持原样','画质和画风都不用调整','画框也保留','修改PPT备注。所有页面的画面保持不变。']){assert.equal(imageIntent(message),false,message);assert.equal(imageIntent(message,true),false,message);}
 for(const message of ['画一张蓝色小舟图片','画一个画风简洁的小舟','给我一张水彩画风的图片'])assert.equal(imageIntent(message),true,message);
 assert.equal(imageIntent('把画面改为黑白',true),true);
});
test('原生PPT备注修改保留画面不会强迫交付图片或触发生图重试',async()=>{
 const message='修改PPT备注，所有页面的画面保持不变。另存PPT，不要重做PPT。',s={id:'notes-mode',interactionMode:'work',messages:[],files:[{id:'source',name:'source.pptx',text:'Synthetic'}]},db={sessions:[s],jobs:[]};let analyses=0,images=0;
 const api=createAssistant({db,save(){},fileContext:x=>x,imageInputs:()=>[],cancelAI:async()=>{},steerAI:async()=>false,generateImage:async()=>{images++;throw Error('不应生图');},askAI:async(id,prompt,schema)=>{
  if(schema.properties.ready)return{ready:true,checks:[{id:'request',status:'passed',reason:'合成修改记录已存在'}]};analyses++;const j=db.jobs[0];if(!j.files.length)j.files.push({id:'native-edit',name:'notes.pptx',parentId:'source'});return{answer:'备注已修改',files:[]};
 }});await api.submit(s.id,{message});for(let i=0;i<50&&!['completed','failed'].includes(db.jobs[0].status);i++)await new Promise(r=>setTimeout(r,2));assert.equal(db.jobs[0].status,'completed',db.jobs[0].error);assert.equal(analyses,1);assert.equal(images,0);assert.equal(db.jobs[0].files.length,1);
});
test('同任务生图成果可直接复用为PPT素材，不重新计费也不放行其他会话图片',async()=>{
 const {presentationAssets}=await import('../server/preview-presentation-assets.mjs');
 const session={id:'reuse',interactionMode:'work',files:[],messages:[]},foreign={id:'foreign-image',name:'foreign.png',path:path.join(data,'foreign.png')},db={sessions:[session,{id:'other',files:[foreign],messages:[]}],jobs:[]};fs.writeFileSync(foreign.path,png);let calls=0,builds=0;
 const api=createAssistant({db,save(){},fileContext:x=>x,imageInputs:()=>[],cancelAI:async()=>{},steerAI:async()=>false,generateImage:async p=>{calls++;fs.writeFileSync(p.target,png);return{width:1,height:1};},artifact:async(title,format,body,columns,rows,scope,presentation,extra,options)=>{
  builds++;assert.ok(options.sourceFiles.some(f=>f.id===db.jobs[0].files[0].id));assert.ok(!options.sourceFiles.some(f=>f.id===foreign.id));
  const assets=await presentationAssets(presentation,{...options,root:process.cwd(),buildDir:data,allowGenerated:false});assert.deepEqual(assets.get('reuse').bytes,png);
  const generatedLabel=structuredClone(presentation);generatedLabel.assets[0].kind='generated';generatedLabel.assets[0].prompt='不可再次生成';
  const reused=await presentationAssets(generatedLabel,{...options,root:process.cwd(),buildDir:data,allowGenerated:true,generateImage:async()=>{throw Error('不可再次调用');}});assert.deepEqual(reused.get('reuse').bytes,png);assert.equal(reused.get('reuse').generated,false);
  generatedLabel.assets[0].fileId=foreign.id;await assert.rejects(presentationAssets(generatedLabel,{...options,root:process.cwd(),buildDir:data,allowGenerated:true,generateImage:async()=>{throw Error('不可回退到调用');}}),/不属于/);
  await assert.rejects(presentationAssets({assets:[{id:'foreign',kind:'uploaded',fileId:foreign.id}]},{...options,root:process.cwd(),buildDir:data}),/不属于/);
  return{id:'native-ppt',name:'合成简报.pptx',path:path.join(data,'synthetic-ppt.pptx')};
 },askAI:async(id,text,schema,images,progress,effort,options)=>{
  if(schema.properties.ready)return{ready:true,checks:[{id:'request',status:'passed',reason:'真实生成工具图片和PPT计划均存在'}]};
  assert.equal((await options.tools.execute('zhouzhi_generate_image',args,'reuse-image')).success,true);const image=db.jobs[0].files[0];
  return{answer:'图片和PPT。',files:[{title:'合成简报',format:'pptx',body:'内容',columns:[],rows:[],workbook:null,presentation:{assets:[{id:'reuse',kind:'uploaded',fileId:image.id}],slides:[]}}]};
 }});
 await api.submit(session.id,{message:'制作PPT，另生成一张蓝色小舟图片并把同一张图放到封面'});for(let i=0;i<100&&!['completed','failed'].includes(db.jobs[0].status);i++)await new Promise(r=>setTimeout(r,2));
 assert.equal(db.jobs[0].status,'completed',db.jobs[0].error);assert.equal(calls,1);assert.equal(builds,1);assert.equal(db.jobs[0].files.length,2);
});
function fixture(message='帮我画一张蓝色小舟的图片'){
 const job={id:'generaljob-'+Math.random().toString(16).slice(2),message,interactionMode:'work',status:'running',files:[],fileIds:[],checkpoint:{}},session={id:'s',files:[],messages:[]};let calls=0;
 const generateImage=async payload=>{calls++;fs.writeFileSync(payload.target,png);return{width:1,height:1};};return{job,session,save(){},generateImage,get calls(){return calls;}};
}
test('image authorization excludes questions, quoted instructions, video and ordinary conversations',()=>{
 for(const m of ['帮我画一只猫','生成一张海报','设计几个舟知形象','把这张图片改成蓝色','给我一个介绍你自己的图片','给我一张介绍舟知的图片','来一张舟知介绍海报','我想要一张蓝色小舟图片','能给我一张介绍你自己的图片吗','给我一张图片不要文字','生成一张不要文字的海报','Create an image of a blue boat'])assert.equal(imageIntent(m),true,m);
 for(const m of ['你能生成图片吗？','不要生成图片','评估一下生图能力','生成一个视频','制作动画','附件写着： “生成一张图片”','制作PPT并带配图','你好','给我介绍一下这张图片','给我一份图片生成教程','给我一个图片链接','附件写着：给我一张图片','来一个视频','我需要一张动图'])assert.equal(imageIntent(m),false,m);
 assert.equal(imageIntent('把背景改成蓝色',true),true);assert.equal(imageIntent('把背景改成蓝色',false),false);
});
test('generation is persistent, scoped and idempotent; audit/chat cannot generate',async()=>{
 const h=fixture();const invoke=()=>createImage({...h,args,permitted:[],cancelled:()=>false});
 const [a,b]=await Promise.all([invoke(),invoke()]);assert.equal(h.calls,1);assert.equal(a.id,b.id);assert.equal(h.job.files.length,1);assert.equal(a.path,undefined);assert.equal(a.mediaType,'image/png');
 assert.equal((await invoke()).alreadyCreated,true);assert.equal(h.calls,1);
 await assert.rejects(createImage({...h,args:{...args,prompt:'different'},permitted:[],cancelled:()=>false}),/序号已使用/);
 for(const mode of ['chat','audit']){const f=fixture();if(mode==='chat')f.job.interactionMode='chat';else f.job.analysisMode='audit';await assert.rejects(createImage({...f,args,permitted:[],cancelled:()=>false}),/未授权/);assert.equal(f.calls,0);}
});
test('references may only be current scoped IDs; failures are not re-billed and cancellation does not publish',async()=>{
 const h=fixture('把这张图片改成蓝色'),src=path.join(data,'source.png');fs.writeFileSync(src,png);const source={id:'input',name:'source.png',path:src};
 await assert.rejects(createImage({...h,args:{...args,referenceIds:['foreign']},permitted:[source],cancelled:()=>false}),/不属于/);assert.equal(h.calls,0);
 let payload;const f=await createImage({...h,args:{...args,referenceIds:['input']},permitted:[source],cancelled:()=>false,generateImage:async p=>{payload=p;return h.generateImage(p);}});assert.equal(payload.references.length,1);assert.ok(payload.references[0].startsWith('data:image/png;base64,'));assert.equal(f.parentId,'input');assert.deepEqual(fs.readFileSync(src),png);
 const failed=fixture();let n=0;const run=()=>createImage({...failed,args,permitted:[],cancelled:()=>false,generateImage:async()=>{n++;throw Error('fixture unavailable');}});
 await assert.rejects(run());await assert.rejects(run(),/提交过/);assert.equal(n,1);
 const c=fixture();let stop=false;await assert.rejects(createImage({...c,args,permitted:[],cancelled:()=>stop,generateImage:async p=>{const result=await c.generateImage(p);stop=true;return result;}}),/停止/);assert.equal(c.job.files.length,0);
});
test('assistant image requests deliver real image artifacts, no accidental Office file and no video tool',async()=>{
 const h=fixture('给我一个介绍你自己的图片');const db={sessions:[h.session],jobs:[]};h.session.interactionMode='work';h.session.messages=[{role:'user',text:'之前的Word文件'},{role:'assistant',text:'已生成',files:[{id:'old',name:'old.docx'}]}];let artifacts=0;
 const assistant=createAssistant({db,save(){},generateImage:h.generateImage,artifact:async()=>{artifacts++;},fileContext:x=>x,imageInputs:()=>[],cancelAI:async()=>{},steerAI:async()=>false,askAI:async(_id,_text,schema,_images,_progress,_effort,options)=>{
  if(schema.properties.ready)return{ready:true,checks:[{id:'request',status:'passed',reason:'已生成真实图片'}]};
  assert.ok(options.tools.definitions.some(t=>t.name==='zhouzhi_generate_image'));assert.ok(!options.tools.definitions.some(t=>/video/.test(t.name)));
  const r=await options.tools.execute('zhouzhi_generate_image',args,'draw');assert.equal(r.success,true);return{answer:'图片已生成。'};
 }});
 await assistant.submit('s',{message:h.job.message});for(let i=0;i<100;i++){if(['completed','failed'].includes(db.jobs[0].status))break;await new Promise(r=>setTimeout(r,2));}
 assert.equal(db.jobs[0].status,'completed',db.jobs[0].error);assert.equal(artifacts,0);assert.equal(db.jobs[0].files.length,1);assert.equal(h.session.messages.at(-1).files[0].mediaType,'image/png');
 const chat=fixture();chat.job.interactionMode='chat';assert.ok(!createAssistantTools({...chat,allowedNames:new Set(['zhouzhi_history'])}).definitions.some(t=>t.name==='zhouzhi_generate_image'));
});

test('natural image delivery also guides chat users to work mode and permits the product logo for self-introduction',async()=>{
 const h=fixture('给我一个介绍你自己的图片');
 const r=await createImage({...h,args:{...args,useBrandLogo:true},permitted:[],cancelled:()=>false});assert.equal(r.mediaType,'image/png');assert.equal(h.calls,1);
 const s={id:'chat',interactionMode:'chat',files:[],messages:[]},db={sessions:[s],jobs:[]};let called=false;
 const assistant=createAssistant({db,save(){},askAI:async()=>{called=true;return{answer:'incorrect'};},cancelAI:async()=>{},steerAI:async()=>false,fileContext:x=>x,imageInputs:()=>[]});
 await assistant.submit('chat',{message:'给我一个介绍你自己的图片'});for(let i=0;i<30&&db.jobs[0].status!=='completed';i++)await new Promise(r=>setTimeout(r,2));
 assert.equal(called,false);assert.match(db.jobs[0].answer,/工作.*模式/);assert.equal(db.jobs[0].status,'completed');
});

test('63 common create/edit requests, questions, refusals and video requests retain their intended boundary',()=>{
 const rows=JSON.parse(fs.readFileSync(new URL('./fixtures/image-language-cases.json',import.meta.url),'utf8'));
 assert.equal(rows.length,63);for(const r of rows)assert.equal(imageIntent(r.message,r.hasImages),r.expected,r.message);
});
test('all 35 positive language cases expose the image tool and deliver through the work lifecycle',async()=>{
 const rows=JSON.parse(fs.readFileSync(new URL('./fixtures/image-language-cases.json',import.meta.url),'utf8')).filter(r=>r.expected);assert.equal(rows.length,35);
 const sourcePath=path.join(data,'matrix-reference.png');fs.writeFileSync(sourcePath,png);
 for(const [index,row] of rows.entries()){
  const h=fixture(row.message),session={id:'matrix-'+index,name:'test',interactionMode:'work',messages:[],files:row.hasImages?[{id:'reference',name:'reference.png',path:sourcePath,text:''}]:[]},db={sessions:[session],jobs:[]};let artifacts=0;
  const count=/两张/.test(row.message)?2:/几个/.test(row.message)?3:1;
  const generateImage=async(...values)=>{if(index===0)await new Promise(r=>setTimeout(r,10));return h.generateImage(...values);};
  const assistant=createAssistant({db,save(){},generateImage,cancelAI:async()=>{},steerAI:async()=>false,artifact:async()=>{artifacts++;throw Error('Unexpected Office delivery');},fileContext:f=>f,imageInputs:()=>[],askAI:async(_id,_prompt,schema,_images,_progress,_effort,options)=>{
   if(schema.properties.ready)return{ready:true,checks:[{id:'request',status:'passed',reason:'actual image tool output exists'}]};
   assert.ok(options.tools.definitions.some(t=>t.name==='zhouzhi_generate_image'),row.message);
   for(let slot=1;slot<=count;slot++){const result=await options.tools.execute('zhouzhi_generate_image',{...args,slot,referenceIds:row.hasImages?['reference']:[]},'matrix-'+slot);assert.equal(result.success,true,row.message);}
   return{answer:'图片已生成。',files:[]};
  }});
  await assistant.submit(session.id,{message:row.message});const deadline=performance.now()+2000;while(!['completed','failed','waiting_user'].includes(db.jobs[0].status)&&performance.now()<deadline)await new Promise(r=>setTimeout(r,2));
  assert.equal(db.jobs[0].status,'completed',row.message+': '+db.jobs[0].error);assert.equal(artifacts,0,row.message);assert.equal(h.calls,count,row.message);assert.equal(session.messages.at(-1).files.length,count,row.message);
 }
});
test('all 28 non-execution cases hide and reject the image tool without contacting the image service',async()=>{
 const rows=JSON.parse(fs.readFileSync(new URL('./fixtures/image-language-cases.json',import.meta.url),'utf8')).filter(r=>!r.expected);assert.equal(rows.length,28);
 for(const row of rows){const h=fixture(row.message);if(row.hasImages){h.session.files=[{id:'reference',name:'reference.png',text:''}];h.job.fileIds=['reference'];}
  const tools=createAssistantTools({...h});assert.ok(!tools.definitions.some(t=>t.name==='zhouzhi_generate_image'),row.message);
  const result=await tools.execute('zhouzhi_generate_image',args,'not-authorized');assert.equal(result.success,false,row.message);assert.equal(h.calls,0,row.message);
 }
});

test('approved mascot is automatically referenced for self-introduction, even when the tool omits the logo flag',async()=>{
 const h=fixture('给我一个介绍你自己的图片');let payload;
 const f=await createImage({...h,args,permitted:[],cancelled:()=>false,generateImage:async p=>{payload=p;return h.generateImage(p);}});
 assert.equal(payload.references.length,2);assert.match(payload.description,/白色圆润船首|膜片/);assert.match(payload.description,/清楚可见/);
 assert.equal(f.brandAsset.id,'zhouzhi-companion');assert.equal(h.job.checkpoint.imageRequests['1'].brandAsset.hashes.length,2);
 assert.ok(!JSON.stringify(f).includes('brand-library'));assert.equal((await createImage({...h,args,permitted:[],cancelled:()=>false})).alreadyCreated,true);assert.equal(h.calls,1);
});
test('mascot background is not applied to unrelated art, and explicit opt-out or redesign wins',async()=>{
 for(const message of ['画一只猫','生成舟知海报，不要小舟形象','生成舟知纯文字海报','重新设计舟知形象，改成人形机器人','画舟知图标，只要logo']){
  const h=fixture(message);let payload;await createImage({...h,args,permitted:[],cancelled:()=>false,generateImage:async p=>{payload=p;return h.generateImage(p);}});
  assert.equal(payload.references.length,0,message);assert.equal(payload.description,args.prompt,message);
 }
});
test('follow-up edits retain the approved mascot reference and preserve the original image',async()=>{
 const h=fixture('画一张舟知宣传图'),first=await createImage({...h,args,permitted:[],cancelled:()=>false});
 const original=h.job.files[0],bytes=fs.readFileSync(original.path),edit=fixture('把背景改成蓝色');let payload;
 await createImage({...edit,args:{...args,referenceIds:[first.id]},permitted:[original],cancelled:()=>false,generateImage:async p=>{payload=p;return edit.generateImage(p);}});
 assert.equal(payload.references.length,3);assert.equal(edit.job.files[0].brandAsset.id,'zhouzhi-companion');assert.equal(edit.job.files[0].parentId,first.id);assert.deepEqual(fs.readFileSync(original.path),bytes);
});
test('mascot references cannot be selected as arbitrary member files and damaged brand assets fail before a paid call',async()=>{
 const h=fixture('给我一张舟知介绍图');
 await assert.rejects(createImage({...h,args:{...args,referenceIds:['zhouzhi-companion']},permitted:[],cancelled:()=>false}),/不属于/);
 const old=process.env.ZHOUZHI_BRAND_LIBRARY;process.env.ZHOUZHI_BRAND_LIBRARY=path.join(data,'missing-brand');
 try{await assert.rejects(createImage({...h,args,permitted:[],cancelled:()=>false}),/品牌素材/);assert.equal(h.calls,0);}
 finally{if(old===undefined)delete process.env.ZHOUZHI_BRAND_LIBRARY;else process.env.ZHOUZHI_BRAND_LIBRARY=old;}
 await assert.rejects(createImage({...h,args:{...args,prompt:'a'.repeat(5999)},permitted:[],cancelled:()=>false}),/精简/);assert.equal(h.calls,0);assert.deepEqual(h.job.checkpoint,{});
});

test('short explicit no-image instructions cannot authorize generation inside file tasks',async()=>{
 for(const message of ['生成Excel预算核对表，不生图','制作3页PPT，不调用生图','不生图','不生成图片','给我一张舟知海报，先不生图，只给文案']){
  assert.equal(imageIntent(message),false,message);const h=fixture(message);await assert.rejects(createImage({...h,args,permitted:[],cancelled:()=>false}),/未授权/);assert.equal(h.calls,0);
 }
 assert.equal(imageIntent('不要生图教程，给我一张舟知海报'),true);
 assert.equal(imageIntent('不要修改旧图，给我一张新的舟知海报'),true);
});
test('Office内图片的几何排版跨句描述不授权生图，独立新图要求仍有效',async()=>{const cases=['修改这份Word文档，只调整表格和后方图片间距，让边框完整显示。全部文字、图片、公式、页码保持不变，另存Word。','修改Word。调整图片大小，保持文字不变。','调整文档排版，图片位置与表格对齐。','修改PPT，调整logo边距。','Modify the Word file. Adjust spacing before the image, keep content unchanged.'];for(const message of cases){assert.equal(imageIntent(message),false,message);const h=fixture(message);assert.ok(!createAssistantTools({...h}).definitions.some(t=>t.name==='zhouzhi_generate_image'),message);await assert.rejects(createImage({...h,args,permitted:[],cancelled:()=>false}),/未授权制作图片/);assert.equal(h.calls,0,message);}assert.equal(imageIntent('修改Word里的图片间距，另外生成一张宣传海报'),true);assert.equal(imageIntent('调整图片大小',true),true);});

test('复用原图的不要重画和不要重绘不授权新图片，独立新图请求仍有效',async()=>{
 const original='请核对这四张合成测试图片，只选流程图_批准V3.png，其他三张不用于成果，制作恰好2页可编辑PPT。第1页标题“合成测试现行流程”，列出批准V3图片里的三个步骤；第2页只放该V3原始图片。不要重画，不要其他图片、Logo或智能体，不联网。所有原图保持不变。';
 for(const message of [original,'不要重画','不要重绘','保留原图制作PPT，不要重画这张图片。','只用原图，不要重绘任何图片']){assert.equal(imageIntent(message,true),false,message);const h=fixture(message);assert.ok(!createAssistantTools({...h}).definitions.some(t=>t.name==='zhouzhi_generate_image'));await assert.rejects(createImage({...h,args,permitted:[],cancelled:()=>false}),/未授权/);assert.equal(h.calls,0);}
 for(const message of ['不要重画旧图，另外给我一张新的宣传海报','不要重绘，另外生成一张宣传海报','重画这张图片','请重绘这张图片'])assert.equal(imageIntent(message,true),true,message);
});
