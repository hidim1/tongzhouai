import test from 'node:test';import assert from 'node:assert/strict';
import {completedProgressIndexes,visibleSendNotice,receiptNotice} from '../src/assistant-presentation.ts';
test('真实HTTP平铺回执和引擎包装回执都关联到确切任务，不遗留排队提示',()=>{
 const text='已排队，当前回答结束后继续处理';
 for(const result of [{id:'accepted',receipt:'queued',notice:text},{job:{id:'accepted'},receipt:'queued',notice:text}]){
  const notice=receiptNotice('s',result);assert.equal(notice.jobId,'accepted');assert.equal(visibleSendNotice(notice,'s',[{id:'accepted',status:'queued'}]),text);assert.equal(visibleSendNotice(notice,'s',[{id:'accepted',status:'completed'}]),'');assert.equal(visibleSendNotice(notice,'s',[{id:'unrelated',status:'completed'}]),text);
 }
 assert.equal(receiptNotice('s',{id:'http-job',job:{id:'other'}}).jobId,'http-job');assert.equal(receiptNotice('s',{}).jobId,undefined);
});
test('同任务多次澄清只在最后一条助理答复显示完成过程，不删改历史文字或其他任务记录',()=>{
 const messages=[{role:'user',jobId:'a',text:'原要求'},{role:'assistant',jobId:'a',text:'必要问题'},{role:'user',jobId:'a',text:'补充',delivery:'steer'},{role:'assistant',jobId:'a',text:'第二个问题'},{role:'assistant',jobId:'b',text:'独立任务'},{role:'assistant',jobId:'a',text:'最终答复'},{role:'assistant',jobId:'running',text:'阶段结果'},{role:'assistant',jobId:'failed',text:'未完成'},{role:'assistant',text:'历史无任务标识'},{role:'assistant',jobId:'unknown',text:'尚未同步任务'}],jobs=[{id:'a',status:'completed'},{id:'b',status:'completed'},{id:'running',status:'running'},{id:'failed',status:'failed'}],before=JSON.stringify({messages,jobs});
 assert.deepEqual([...completedProgressIndexes(messages,jobs)],[5,4]);assert.equal(JSON.stringify({messages,jobs}),before);assert.equal(completedProgressIndexes(messages,[]).size,0);assert.equal(completedProgressIndexes([],jobs).size,0);
 for(const status of ['running','queued','waiting_user','failed','cancelled'])assert.equal(completedProgressIndexes(messages,[{id:'a',status}]).size,0);
});
test('发送回执按确切会话和任务状态显示，等待同步不猜完成，排队到执行及终态后不留旧排队提示',()=>{
 const notice={sessionId:'s',jobId:'queued',text:'已排队，当前回答结束后继续处理'};
 assert.equal(visibleSendNotice(notice,'other',[]),'');assert.equal(visibleSendNotice(notice,'s',[]),notice.text);assert.equal(visibleSendNotice(notice,'s',[{id:'other-job',status:'completed'}]),notice.text);
 for(const status of ['queued','unknown'])assert.equal(visibleSendNotice(notice,'s',[{id:'queued',status}]),notice.text);
 for(const status of ['running','waiting_user','completed','failed','cancelled'])assert.equal(visibleSendNotice(notice,'s',[{id:'queued',status}]),'');
 assert.equal(visibleSendNotice({sessionId:'s',text:'兼容未关联任务的通知'},'s',[]),'兼容未关联任务的通知');assert.equal(visibleSendNotice({...notice,text:''},'s',[]),'');
 assert.equal(visibleSendNotice({...notice,text:'已从桌面助手发送'},'s',[{id:'queued',status:'completed'}]),'');assert.equal(visibleSendNotice({...notice,text:'已补充到本轮'},'s',[{id:'queued',status:'running'}]),'');
});
