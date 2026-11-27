import test from 'node:test';import assert from 'node:assert/strict';
import {normalizeDocumentDraft} from '../server/assistant-document-formatting.mjs';
import {parseMarkdown,nodeText} from '../shared/markdown.mjs';
import {createAssistant} from './helpers/assistant-artifact-storage.mjs';
test('新Word/PDF数字标签冒号移出加粗标记，保留编号和文字，修正幂等且不改输入',()=>{
 const body='## 待补信息\n\n- **0041：**确认实际收到数量，未知不是0。\n- **0100：**提供每桶容量，保留20 L和2桶。\n- **0999：**确认补充订单。',input={answer:'已整理',files:[{format:'pdf',body},{format:'docx',body},{format:'md',body},{format:'xlsx',body}]},old=structuredClone(input),fixed=normalizeDocumentDraft(input);
 assert.deepEqual(input,old);assert.deepEqual(fixed.repairs,[{fileIndex:0,numericLabelEmphasis:3},{fileIndex:1,numericLabelEmphasis:3}]);assert.match(fixed.draft.files[0].body,/\*\*0041\*\*：确认/);assert.equal(normalizeDocumentDraft(fixed.draft).draft,fixed.draft);
 assert.equal(nodeText(parseMarkdown(fixed.draft.files[0].body)),nodeText(parseMarkdown(body)).replace(/\*\*/g,''));assert.equal(fixed.draft.files[2],input.files[2]);assert.equal(fixed.draft.files[3],input.files[3]);
});
test('代码、链接、转义、引用说明、非数字标签和普通文字保留，默认Markdown解释不改变',()=>{
 for(const body of ['`**0041：**确认`','```\n**0041：**确认\n```','[**0041：**确认](https://example.com)','\\*\\*0041：\\*\\*确认','> **0041：**确认','“**0041：**确认”是源代码','**A041：**确认','计算：2**3；编号0041。','**0041**：确认']){
  const input={files:[{format:'pdf',body}]};assert.equal(normalizeDocumentDraft(input).draft,input,body);
 }
 assert.match(nodeText(parseMarkdown('**0041：**确认')),/\*\*0041：\*\*/,'共享Markdown和原样转换仍保留原规则');
});
test('实际任务引擎在独立验收前只修正新写Word/PDF，草稿审阅和最终制作使用同一完整正文',async()=>{
 const s={id:'format',interactionMode:'work',files:[],messages:[]},db={sessions:[s],jobs:[]};let analyses=0,audits=0,builds=0;const body='- **0041：**确认数量和单价。保留20 L和2桶，不猜换算。';
 const assistant=createAssistant({db,save(){},fileContext:x=>x,imageInputs:()=>[],steerAI:async()=>false,cancelAI:async()=>{},askAI:async(_id,_text,schema)=>{
  if(schema.properties.ready){audits++;assert.equal(db.jobs[0].checkpoint.analysisDraft.files[0].body,body.replace('0041：**','0041**：'));return{ready:true,checks:[{id:'request',status:'passed',reason:'完整正文已核对'}]};}
  analyses++;return{answer:'已生成',files:[{title:'说明',format:'docx',body}]};
 },artifact:async(_t,_f,actual,_c,_r,_s,_p,_e,o)=>{builds++;assert.equal(actual,body.replace('0041：**','0041**：'));o.onContentVerified({contentVerified:true});return{id:'doc',name:'说明.docx'};}});
 await assistant.submit(s.id,{message:'生成Word说明并逐项核对内容'});for(let i=0;i<150&&!['completed','failed'].includes(db.jobs[0]?.status);i++)await new Promise(r=>setTimeout(r,2));assert.equal(db.jobs[0].status,'completed');assert.equal(analyses,1);assert.equal(audits,1);assert.equal(builds,1);assert.equal(db.jobs[0].checkpoint.authoringFormatting[0].repairs[0].numericLabelEmphasis,1);
});
