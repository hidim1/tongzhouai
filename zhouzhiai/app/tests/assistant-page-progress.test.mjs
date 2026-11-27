import test from 'node:test';import assert from 'node:assert/strict';
import {recordPageImage} from '../server/assistant-page-progress.mjs';
const source={id:'synthetic-word',sha256:'a'.repeat(64),totalPages:3};
test('逐页图像进度对乱序与重复调用准确计数，不把单页或历史记录当作当前全文核验',()=>{
 const reads=new Map(),at=page=>recordPageImage(reads,{...source,page});
 const second=at(2);assert.deepEqual(second.pagesReturned,[2]);assert.equal(second.nextPage,1);assert.equal(second.remainingPageCount,2);assert.equal(second.allPageImagesReturned,false);
 assert.deepEqual(at(2),second);assert.deepEqual(at(1).pagesReturned,[1,2]);
 const done=at(3);assert.deepEqual(done.pagesReturned,[1,2,3]);assert.equal(done.remainingPageCount,0);assert.equal(done.nextPage,null);assert.equal(done.allPageImagesReturned,true);assert.match(done.note,/不代表内容或版式核验通过/);assert.equal(done.contentVerified,undefined);
 assert.deepEqual(recordPageImage(new Map(),{...source,page:3}).pagesReturned,[3]);
 assert.deepEqual(recordPageImage(reads,{...source,id:'other',page:1}).pagesReturned,[1]);
});
test('页面进度拒绝版本漂移、页数漂移和越界，失败不增加已返回范围',()=>{
 const reads=new Map();recordPageImage(reads,{...source,page:1});
 for(const change of [{sha256:'b'.repeat(64)},{totalPages:4}])assert.throws(()=>recordPageImage(reads,{...source,...change,page:2}),{code:'TASK_SOURCE_CHANGED'});
 for(const page of [0,4,1.5])assert.throws(()=>recordPageImage(reads,{...source,page}),/页面记录无效/);
 assert.deepEqual(recordPageImage(reads,{...source,page:1}).pagesReturned,[1]);
});
