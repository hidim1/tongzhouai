import test from 'node:test';
import assert from 'node:assert/strict';
import {currentScaleDownload as visible} from '../src/project-step-documents.mjs';

const ready={id:'original',nodeId:'a',designEdit:3};
const scale={id:'original',nodeId:'a'};
test('同节点同版只在当前文件就绪后显示备用下载',()=>{
 assert.equal(visible(ready,'a',3,scale),true);
 for(const args of [[null,'a',3,scale],[ready,null,3,scale],[ready,'a',3,null],[ready,'b',3,scale],[ready,'a',3,{...scale,nodeId:'b'}]])assert.equal(visible(...args),false);
});
test('本地设计一经修改，自动保存前旧文件和提示就失效',()=>{
 assert.equal(visible(ready,'a',4,scale),false);
 assert.equal(visible({...ready,designEdit:4},'a',4,scale),true);
});
test('采用清单后只提供反写文件，即使节点及输入未变',()=>{
 const adopted={...scale,id:'adopted',acceptedFromSha256:'previous'};
 assert.equal(visible(ready,'a',3,adopted),false);
 assert.equal(visible({...ready,id:adopted.id},'a',3,adopted),true);
});
