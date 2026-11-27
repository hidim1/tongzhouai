import test from 'node:test';
import assert from 'node:assert/strict';
import {checkedLayoutPages,reviewOfficePages,officeLayoutReviewSchema} from '../server/office-layout-review.mjs';

const observation=(kind='style_suggestion',evidence='可读的英文标题与中文表格并列')=>({kind,location:'图表标题区域',evidence});
test('真实记录里的混排和独立工作表留白只形成建议，仍逐页返回明确检查记录',async()=>{
 let calls=0;
 const result=await reviewOfficePages(['actual-page-1.png','actual-page-2.png'],{id:'saved-pages',askAI:async(id,prompt,schema,images,_tools,_effort,options)=>{
  calls++;assert.equal(id,'saved-pages');assert.equal(schema,officeLayoutReviewSchema);assert.deepEqual(images,['actual-page-1.png','actual-page-2.png']);assert.match(prompt,/独立工作表/);assert.match(prompt,/实际阅读障碍/);assert.equal(options.allowWebSearch,false);assert.equal(options.privateResult,true);
  return{pages:[{page:2,observations:[observation('style_suggestion','独立控制工作表可读，下方留白')]},{page:1,observations:[observation()]}]};
 }});
 assert.equal(calls,1);assert.equal(result.allPagesReviewed,true);assert.deepEqual(result.pages.map(p=>p.page),[1,2]);assert.equal(result.issues.length,0);assert.equal(result.advisories.length,2);
});
test('每类实际阅读障碍都阻断；同页建议不能遮盖缺字、裁切或数字溢出',async()=>{
 for(const kind of ['clipping','overlap','missing_glyphs','numeric_overflow','image_distortion','unreadable_text','reading_order_break']){
  const result=await reviewOfficePages(['one'],{askAI:async()=>({pages:[{page:1,observations:[observation(),observation(kind,'数量单元格为####，实际数值不可见')]}]})});
  assert.equal(result.issues.length,1,kind);assert.equal(result.issues[0].kind,kind);assert.equal(result.issues[0].pageStart,1);assert.equal(result.advisories.length,1);
 }
});
test('拒绝遗漏、重复、错批页码，空证据、未知类别和旧的总布尔结果，不以默认成功补齐',()=>{
 const good={page:1,observations:[]};
 for(const result of [null,{acceptable:true,issues:[]},{pages:[]},{pages:[good,good]},{pages:[{...good,page:2}]},{pages:[good],acceptable:true},{pages:[{page:1}]},{pages:[{...good,observations:[{...observation(),kind:'looks_bad'}]}]},{pages:[{...good,observations:[{...observation('clipping'),evidence:'  '}]}]},{pages:[{...good,observations:[{...observation('overlap'),location:''}]}]}])assert.throws(()=>checkedLayoutPages(result,1,1),{code:'OFFICE_REVIEW_INCOMPLETE'});
 assert.throws(()=>checkedLayoutPages({pages:[good]},4,1),{code:'OFFICE_REVIEW_INCOMPLETE'});
});
test('七页真实路径分为三批，各页只送一次、全覆盖；后续批缺页不算全部检查',async()=>{
 const pages=Array.from({length:7},(_,i)=>'actual-'+(i+1)),seen=[];
 const askAI=async(_id,_prompt,_schema,images)=>{seen.push(...images);return{pages:images.map(path=>({page:Number(path.split('-')[1]),observations:[]}))};};
 const report=await reviewOfficePages(pages,{askAI});assert.deepEqual(seen,pages);assert.equal(report.pageCount,7);assert.deepEqual(report.pages.map(p=>p.page),[1,2,3,4,5,6,7]);assert.equal(report.allPagesReviewed,true);
 await assert.rejects(reviewOfficePages(pages,{askAI:async(...args)=>{const result=await askAI(...args);if(result.pages[0].page===4)result.pages.pop();return result;}}),{code:'OFFICE_REVIEW_INCOMPLETE'});
});
test('取消后不发新批次或认可旧结果；无服务或空页面不可通过',async()=>{
 let calls=0,cancelled=false;
 await assert.rejects(reviewOfficePages(['one'],{cancelled:()=>true,askAI:async()=>{calls++;}}),/停止/);assert.equal(calls,0);
 await assert.rejects(reviewOfficePages(['one'],{cancelled:()=>cancelled,askAI:async()=>{cancelled=true;return{pages:[{page:1,observations:[]}]};}}),/停止/);
 await assert.rejects(reviewOfficePages([],{askAI:async()=>{}}),{code:'OFFICE_REVIEW_INCOMPLETE'});await assert.rejects(reviewOfficePages(['one']),{code:'OFFICE_REVIEW_INCOMPLETE'});
});
