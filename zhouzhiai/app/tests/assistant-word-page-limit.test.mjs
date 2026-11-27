import test from 'node:test';import assert from 'node:assert/strict';
import {generatedWordPageLimit,assertWordPageLimit} from '../server/assistant-word-page-limit.mjs';
test('仅明确的新Word一页要求形成页数约束，引用/PDF/取消限制不串入',()=>{
 for(const text of ['做一个能填空的一页Word交接会议议程','生成1页的DOCX','Word议程控制在一页','one-page Word agenda'])assert.equal(generatedWordPageLimit(text),1,text);
 for(const text of ['做一页PDF','阅读Word第1页','附件中要求一页Word','“一页Word”是什么意思','report.docx 的第一页','生成Word'])assert.equal(generatedWordPageLimit(text),null,text);
 for(const text of ['Word允许分页','Word不限页数','不要限制为一页Word','别生成一页Word'])assert.equal(generatedWordPageLimit(['生成一页Word',text]),null,text);
});
test('真实两页不能以模型通过覆盖页数门禁，未要求页数时保留多页',()=>{
 assertWordPageLimit(1,1);assertWordPageLimit(2,null);
 for(const count of [0,2,20,NaN])assert.throws(()=>assertWordPageLimit(count,1),{code:'WORD_PAGE_LIMIT_FAILED'});
});
