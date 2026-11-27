import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {createServer} from 'vite';
import {load} from 'cheerio';
test('ordinary-account knowledge frontend stays closed without mounting diagnosis inputs or history',async()=>{
 const vite=await createServer({server:{middlewareMode:true},appType:'custom'});
 try{
  const {KnowledgeLibrary}=await vite.ssrLoadModule('/src/KnowledgeLibrary.tsx');
  for(const aiConnected of [false,true]){
   const page=load(renderToStaticMarkup(React.createElement(KnowledgeLibrary,{admin:false,aiConnected})));
   assert.equal(page('h1').text(),'膜设备知识库');assert.equal(page('h2').text(),'尚未开放');
   assert.equal(page('input,textarea,select,form,button').length,0);
   assert.equal(page.text().includes('部件故障诊断'),false);assert.equal(page.text().includes('诊断记录'),false);
  }
 }finally{await vite.close();}
});
