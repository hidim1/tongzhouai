import test from 'node:test';
import assert from 'node:assert/strict';
import {composerAction,processingLabel} from '../src/assistant-input.ts';
test('回车发送或排队，只有显式组合键引导；换行、输入法及重复按键保护',()=>{
 for(const running of [false,true]){
  assert.equal(composerAction({key:'Enter'},running),'queue');
  assert.equal(composerAction({key:'Enter',shiftKey:true},running),null);
  for(const modifier of ['ctrlKey','metaKey']){
   assert.equal(composerAction({key:'Enter',[modifier]:true},running),running?'steer':'queue');
   assert.equal(composerAction({key:'Enter',shiftKey:true,[modifier]:true},running),null);
  }
  for(const input of [{key:'Enter',isComposing:true},{key:'Enter',keyCode:229},{key:'Enter',repeat:true},{key:'Enter',altKey:true},{key:'Tab'}])assert.equal(composerAction(input,running),null);
  assert.equal(composerAction({key:'Enter',ctrlKey:true},running,true),null);
 }
});
test('只格式化服务端实测处理时长；缺失记录不伪装为零或墙钟等待时长',()=>{
 assert.equal(processingLabel(18000),'已处理 18 秒');
 assert.equal(processingLabel(543000),'已处理 9 分 3 秒');
 assert.equal(processingLabel(18000,true),'已处理至少 18 秒');
 assert.equal(processingLabel(0),'已处理 0 秒');
 for(const value of [undefined,null,NaN,Infinity,-1])assert.equal(processingLabel(value),'');
});
