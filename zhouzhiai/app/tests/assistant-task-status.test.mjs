import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createServer} from 'vite';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {load} from 'cheerio';
test('等待用户和系统失败分开呈现，等待时可取消而非继续转圈',async()=>{
 const cacheDir=fs.mkdtempSync(path.join(os.tmpdir(),'zhouzhi-task-status-'));
 const vite=await createServer({configLoader:'runner',cacheDir,server:{middlewareMode:true,hmr:false},appType:'custom'});
 try{
  const {AssistantTaskStatus}=await vite.ssrLoadModule('/src/AssistantTaskStatus.tsx');
  const render=job=>load(renderToStaticMarkup(React.createElement(AssistantTaskStatus,{job,busy:false,onCancel(){},onContinue(){}})));
  const waiting=render({id:'j',status:'waiting_user'});assert.match(waiting('[role=status]').text(),/等待你补充后继续/);assert.equal(waiting('button').text(),'取消此任务');assert.equal(waiting('[role=alert]').length,0);
  const failed=render({id:'j',status:'failed',error:'未收到有效答复',canResume:true});assert.match(failed('[role=alert]').text(),/未收到有效答复/);assert.equal(failed('button').text(),'继续处理');assert.doesNotMatch(failed.text(),/等待你补充/);
  assert.equal(render({id:'j',status:'completed'})('button').length,0);
  const file={id:'kept',name:'已完成部分.docx',url:'/api/preview/outputs/kept'};
  for(const status of ['failed','cancelled','waiting_user']){const p=render({id:'j',status,files:[file]});assert.equal(p('[aria-label="已保留成果"] a').attr('href'),file.url);assert.match(p.text(),/尚未全部完成/);}
  assert.equal(render({id:'j',status:'completed',files:[file]})('[aria-label="已保留成果"]').length,0);
 }finally{await vite.close();fs.rmSync(cacheDir,{recursive:true,force:true});}
});
test('处理过程展示业务动作及真实状态，默认折叠且没有虚构百分比',async()=>{
 const cacheDir=fs.mkdtempSync(path.join(os.tmpdir(),'zhouzhi-progress-ui-'));
 const vite=await createServer({configLoader:'runner',cacheDir,server:{middlewareMode:true,hmr:false},appType:'custom'});
 try{
  const {AssistantProgress}=await vite.ssrLoadModule('/src/AssistantProgress.tsx');
  const items=[{id:'1',label:'正在读取资料：说明书.docx',status:'completed'},{id:'2',label:'正在修改并校验文档',status:'running'}];
  const render=props=>load(renderToStaticMarkup(React.createElement(AssistantProgress,{items,...props})));
  const running=render({running:true,elapsed:'用时 2 分钟'});assert.match(running('[role=status]').text(),/正在修改并校验文档/);assert.match(running('ol').text(),/已读取资料/);assert.equal(running('details').attr('open'),undefined);assert.equal(running('[role=progressbar]').length,0);
  const completed=render({items:items.map(i=>({...i,status:'completed'}))});assert.equal(completed('[role=status]').length,0);assert.match(completed('ol').text(),/已修改并校验文档/);
 }finally{await vite.close();fs.rmSync(cacheDir,{recursive:true,force:true});}
});
