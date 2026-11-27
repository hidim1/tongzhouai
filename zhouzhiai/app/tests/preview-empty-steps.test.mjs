import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'vite';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {load} from 'cheerio';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

test('没有方案版本也显示预算与成果步骤，操作禁用；有版本恢复正常内容',async()=>{
 const cacheDir=fs.mkdtempSync(path.join(os.tmpdir(),'zhouzhi-empty-steps-vite-'));
 const vite=await createServer({configLoader:'runner',cacheDir,server:{middlewareMode:true,hmr:false},appType:'custom'});
 try{
  const {MembraneWorkspace}=await vite.ssrLoadModule('/src/MembraneWorkspace.tsx');
  const base={project:{id:'empty-project',name:'空项目',files:[]},boot:{engine:{connected:false,authenticated:false},jobs:[]},state:{versions:[],jobs:[],images:[]},busy:false,perform:()=>{},onUpload:()=>{},onCreate:()=>{}};
  const html=renderToStaticMarkup(React.createElement(MembraneWorkspace,base));
  assert.match(html,/详细预算核对<\/h2>/);assert.match(html,/输出本方案成果<\/h2>/);
  assert.equal((html.match(/待采用部件核对清单/g)||[]).length,2);
  const $=load(html);
  for(const label of ['保存预算核对','导出方案资料','编制投标材料','生成效果图']){
   const button=$('button').filter((_,el)=>$(el).text()===label);
   assert.equal(button.length,1,label);assert.ok(button.is('[disabled]'),label);
  }
  assert.ok(!html.includes('预算核对数据读取中'));
  assert.equal($('button').filter((_,el)=>$(el).text()==='上传招标 / 设计资料 / 图纸').length,1);
  assert.equal($('.mw-estimate button').filter((_,el)=>/招标|上传|资料/.test($(el).text())).length,0);
  assert.ok(!html.includes('结合项目资料，生成新清单'));assert.ok(!html.includes('用舟知 AI 核对部件与数量'));assert.equal($('.bom-audit .mw-number').text(),'2');assert.equal($('button').filter((_,el)=>$(el).text()==='上传招标 / 设计资料 / 图纸').closest('section').find('.mw-number').text(),'4');assert.equal($('.bom-audit button').filter((_,el)=>$(el).text()==='核对部件与数量').length,1);
  assert.ok(!html.includes('可能计费'));
  const version={id:'version-test',projectId:'empty-project',name:'模拟版本',mode:'live',status:'draft',rows:[],documents:[],questions:[],summary:'模拟内容',outputs:[]};
  const generated=renderToStaticMarkup(React.createElement(MembraneWorkspace,{...base,state:{...base.state,versions:[version]}}));
  assert.ok(!generated.includes('mw-pending-budget-title'));assert.ok(!generated.includes('待采用部件核对清单'));
  assert.match(generated,/预算核对数据读取中/);
  assert.match(generated,/<button class="zh-secondary">[\s\S]*?导出方案资料<\/button>/);
  const generatedPage=load(generated);
  assert.equal(generatedPage('button').filter((_,el)=>generatedPage(el).text()==='生成效果图').length,1);
  assert.ok(!generated.includes('可能计费'));
 }finally{await vite.close();fs.rmSync(cacheDir,{recursive:true,force:true});}
});
