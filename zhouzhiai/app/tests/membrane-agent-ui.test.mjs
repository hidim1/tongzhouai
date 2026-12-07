import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'vite';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {load} from 'cheerio';

test('Agent execution, tool count, stop control, and failure reason render without hidden checkpoints',async()=>{
  const vite=await createServer({configLoader:'runner',server:{middlewareMode:true,hmr:false},appType:'custom'});
  try{
    const {MembraneAgentStatus}=await vite.ssrLoadModule('/src/MembraneAgentStatus.tsx');
    const jobs=[
      {id:'failed',type:'scheme-documents',status:'failed',error:'连接授权未配置，请在设置中配置。',errorCode:'MEMBRANE_AUTH_REQUIRED',membraneAgent:{rounds:1,toolCalls:0,events:[]}},
      {id:'active',type:'bom-audit',status:'running',phase:'校验发现问题，正在修正',membraneAgent:{rounds:2,toolCalls:5,events:[{at:'2026-11-28T06:00:00Z',phase:'正在读取预算任务与资料',status:'running'}]}},
      {id:'review',type:'ai-estimate',status:'completed',membraneAgent:{rounds:1,toolCalls:7,events:[],referenceReview:{standardsUsed:1,pending:['缺压力驱动准则，不能套用电驱动要求。','<img src=x onerror=alert(1)>'],engineeringApproved:false}}},
    ];
    const html=renderToStaticMarkup(React.createElement(MembraneAgentStatus,{jobs})), $=load(html);
    assert.equal($('[role="alert"]').length,1);assert.match($('[role="alert"]').text(),/连接授权未配置/);assert.match(html,/MEMBRANE_AUTH_REQUIRED/);
    assert.equal($('button').filter((_,el)=>$(el).text()==='停止任务').length,1);
    assert.match(html,/5 次工具调用/);assert.match(html,/2 轮处理/);assert.match(html,/查看执行记录/);assert.match(html,/14:00:00/);
    assert.doesNotMatch(html,/checkpoint|threadId/);
    assert.match(html,/1 项准则引用/);assert.match(html,/2 项待确认/);assert.match(html,/缺压力驱动准则/);
    assert.match(html,/不代表工程审签/);assert.equal($('img').length,0);
    const empty=renderToStaticMarkup(React.createElement(MembraneAgentStatus,{jobs:[]}));assert.match(empty,/从下方发起任务/);
  }finally{await vite.close();}
});
