import test from 'node:test';import assert from 'node:assert/strict';
import {reviewLimitedDisclosure} from '../server/assistant-audit-disclosure.mjs';
import {runTaskLoop} from '../server/assistant-workflow.mjs';
const verdict=()=>({ready:true,checks:[{id:'request',status:'limited',reason:'图片文字无法确认'}]});
test('internal limited verdict cannot publish an unconditional answer or an invented/unrelated quotation',async()=>{
 for(const row of [{id:'request',disclosed:false,quote:''},{id:'request',disclosed:true,quote:'图片文字尚未确认'}]){const v=verdict();await reviewLimitedDisclosure({job:{id:'j',message:'核对图片'},draft:{answer:'已全部核对通过。'},verdict:v,askAI:async()=>({disclosures:[row]})});assert.equal(v.ready,false);assert.equal(v.checks[0].status,'missing');}
 const v=verdict();await reviewLimitedDisclosure({job:{id:'j',message:'核对图片'},draft:{answer:'金额一致；图片文字尚未确认，请提供清晰图片。'},verdict:v,askAI:async()=>({disclosures:[{id:'request',disclosed:true,quote:'图片文字尚未确认，请提供清晰图片。'}]})});assert.equal(v.ready,true);assert.equal(v.checks[0].status,'limited');
 await assert.rejects(reviewLimitedDisclosure({job:{id:'j'},draft:{answer:'尚未确认'},verdict:verdict(),askAI:async()=>({disclosures:[{id:'foreign',disclosed:true,quote:'尚未确认'}]})}),/结果无效/);
});
test('actual response workflow repairs private limited versus public all-done mismatch before publication',async()=>{
 const job={id:'j',message:'核对资料',deliveryFormats:[],files:[],checkpoint:{analysisDraft:{answer:'已全部完成。',files:[]}}};let repairs=0,quotes=0;
 const result=await runTaskLoop({job,tools:{definitions:[]},save(){},cancelled:()=>false,analyze:async instructions=>{repairs++;assert.match(instructions,/未明确披露/);return{answer:'现有资料可核对金额；图片文字尚未确认，请补充清晰图片。',files:[]};},askAI:async(_id,prompt,schema)=>{if(schema.properties.disclosures){quotes++;const answer=JSON.parse(prompt.slice(prompt.indexOf('\n')+1)).answer;return{disclosures:[{id:'request',disclosed:answer.includes('尚未确认'),quote:answer.includes('尚未确认')?'图片文字尚未确认，请补充清晰图片。':''}]};}return verdict();}});
 assert.equal(repairs,1);assert.equal(quotes,2);assert.match(result.answer,/尚未确认/);assert.equal(job.checkpoint.audit.protocolVersion,12);assert.equal(job.checkpoint.auditHistory[0].ready,false);assert.equal(job.checkpoint.auditHistory[0].checks[0].reviewerStatus,'limited');
});
