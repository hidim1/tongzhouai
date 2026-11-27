import test from 'node:test';import assert from 'node:assert/strict';import {applyPresentationLayoutPatches,presentationDraftIssues,presentationReviewSchemaFor,reviewPresentation,repairPresentationLayout} from '../server/preview-presentation-review.mjs';import {presentationFacts} from '../server/preview-canvas.mjs';import {matchesOutputSchema} from '../server/preview-result.mjs';
const text={id:'source',kind:'text',role:'body',text:'小计11.62 kg\n原始来源',x:64,y:100,width:440,height:70,fontSize:25,bold:false,color:'#112233'},image={id:'photo',kind:'image',assetId:'R4',fit:'contain',layer:'content',x:64,y:220,width:440,height:176},table={id:'data',kind:'table',headers:['编号','kg'],rows:[['0022','3.52']],columnWeights:[1,1],x:530,y:100,width:480,height:125,fontSize:24};
const fixture=()=>({design:{fontFamily:'Arial Unicode MS'},assets:[{id:'R4',kind:'uploaded',fileId:'approved'}],slides:[{layout:'canvas',title:'合成核对',notes:'真实来源与日期',background:'#FFFFFF',elements:[structuredClone(text),structuredClone(image),structuredClone(table)]}]});
const patch={kind:'text',id:'source',x:70,y:110,width:460,height:76,fontSize:25,bold:false,color:'#112233'};
test('layout repair updates geometry only; text, notes, data, image source and original plan are preserved',async()=>{
 const plan=fixture(),decision={acceptable:false,problems:['文字靠边'],repairs:[{index:0,elements:[patch]}]},observed=[];const updated=await repairPresentationLayout(plan,'文字靠边',{askAI:async()=>decision,onReview:async v=>observed.push(v)});assert.equal(updated.slides[0].elements[0].x,70);assert.equal(plan.slides[0].elements[0].x,64);assert.equal(presentationFacts(updated),presentationFacts(plan));assert.equal(observed[0].stage,'plan_geometry');
 await assert.rejects(reviewPresentation(plan,['real-page.png'],{askAI:async()=>decision,onReview:async v=>observed.push(v)}),err=>err.revisedPresentation&&presentationFacts(err.revisedPresentation)===presentationFacts(plan));assert.equal(observed[1].stage,'actual_pages');
 for(const invalid of [{...patch,text:'改数字11.38'},{...patch,id:'outside'},{...patch,fontSize:18},{...patch,kind:'image',assetId:'unapproved'}])assert.throws(()=>applyPresentationLayoutPatches(plan,[{index:0,elements:[invalid]}],[0]),/非排版字段/);
 assert.throws(()=>applyPresentationLayoutPatches(plan,[{index:1,elements:[patch]}],[0]),/越界/);assert.throws(()=>applyPresentationLayoutPatches(plan,[{index:0,elements:[patch,patch]}],[0]),/重复元素/);
});
test('new presentation planning identifies actual escaped newline mistakes before review without rewriting literal examples or native files',()=>{
 const plan=fixture(),draft={files:[{format:'pptx',presentation:plan}]},job={message:'制作合成核对PPT'};plan.slides[0].elements[0].text='原件数：29件。\\n原合计：10.66 kg';assert.equal(presentationDraftIssues(draft,job).length,1);assert(plan.slides[0].elements[0].text.includes('\\n'));
 assert.deepEqual(presentationDraftIssues(draft,{...job,editOnly:true}),[]);assert.deepEqual(presentationDraftIssues(draft,{message:'逐字展示转义示例'}),[]);assert.deepEqual(presentationDraftIssues(draft,job,[{text:'来源代码\\n示例'}]),[]);
 plan.slides[0].elements[0].text='原件数：29件。\n原合计：10.66 kg';assert.deepEqual(presentationDraftIssues(draft,job),[]);plan.slides[0].elements[0].text='C:\\new-folder';assert.deepEqual(presentationDraftIssues(draft,job),[]);
});
test('each review batch schema binds an element ID to its actual kind and page before repair generation',()=>{
 const plan=fixture();plan.slides.push({elements:[{...image,id:'another-page-image'}]});const schema=presentationReviewSchemaFor(plan,[0,1]),decision=(index,element)=>({acceptable:false,problems:[],repairs:[{index,elements:[element]}]});
 assert(matchesOutputSchema(decision(0,patch),schema));assert(!matchesOutputSchema(decision(0,{kind:'image',id:'source',x:64,y:136,width:500,height:300}),schema));assert(!matchesOutputSchema(decision(0,{kind:'image',id:'another-page-image',x:64,y:136,width:500,height:300}),schema));assert(!matchesOutputSchema(decision(1,patch),schema));
});
test('geometry repair constrains a named page even when element IDs repeat on other slides',async()=>{
 const plan=fixture();
 plan.slides.push(structuredClone(plan.slides[0]));
 const decision=index=>({acceptable:false,problems:[],repairs:[{index,elements:[patch]}]});
 const updated=await repairPresentationLayout(plan,'第2页的文字超出画布',{askAI:async(_id,_prompt,schema)=>{
  assert(matchesOutputSchema(decision(1),schema));
  assert(!matchesOutputSchema(decision(0),schema));
  return decision(1);
 }});
 assert.deepEqual(updated.slides[0],plan.slides[0]);
 assert.equal(updated.slides[1].elements[0].x,70);
 assert.equal(presentationFacts(updated),presentationFacts(plan));
});
