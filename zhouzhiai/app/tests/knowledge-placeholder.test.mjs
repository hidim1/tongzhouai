import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {createServer} from 'vite';
import {load} from 'cheerio';
test('member view offers questions and source lookup; only admin gets the management switch',async()=>{
 const vite=await createServer({server:{middlewareMode:true},appType:'custom'});
 try{
  const {KnowledgeLibrary}=await vite.ssrLoadModule('/src/KnowledgeLibrary.tsx');
  for(const admin of [false,true]){
   const page=load(renderToStaticMarkup(React.createElement(KnowledgeLibrary,{admin})));
   assert.equal(page('h1').text(),'膜设备知识库');
   assert.equal(page('#kd-problem').length,1);
   assert.match(page.text(),/卷式膜知识图谱/);
   assert.equal(page('nav button').filter((_,b)=>page(b).text()==='资料管理').length,Number(admin));
   assert.equal(page('input[type=file]').length,0);
  }
 }finally{await vite.close();}
});
