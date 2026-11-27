import test from 'node:test';import assert from 'node:assert/strict';
import {prepareStepOneDownload,startStepOneDownload} from '../src/step-one-download.mjs';
const url='/api/preview/projects/project-test/step-one/documents/step-export-1234-abcd/download';
const bytes=new Uint8Array([80,75,3,4,1,2]),mime='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
test('authenticated Excel download retains the exact response bytes and cleans up only explicitly',async()=>{
 let observed,blob,revoked=false;const file=await prepareStepOneDownload(url,'原格式_开发建议书.xlsx',bytes.length,{fetch:async(u,o)=>{observed={u,o};return new Response(bytes,{headers:{'Content-Type':mime,'Content-Length':String(bytes.length)}});},URL:{createObjectURL:b=>{blob=b;return 'blob:verified';},revokeObjectURL:()=>{revoked=true;}}});
 assert.equal(observed.u,url);assert.equal(observed.o.credentials,'same-origin');assert.equal(observed.o.redirect,'error');assert.deepEqual(new Uint8Array(await blob.arrayBuffer()),bytes);assert.equal(file.name,'原格式_开发建议书.xlsx');assert.equal(revoked,false);
 let appended=false,clicked=false,removed=false;const anchor={click(){assert(appended);clicked=true;},remove(){removed=true;}};startStepOneDownload(file,{createElement:()=>anchor,body:{appendChild:()=>{appended=true;}}});assert(clicked&&removed);assert.equal(anchor.download,file.name);file.dispose();assert(revoked);
});
test('login failure, HTML, truncated transfer and foreign URLs do not become XLSX downloads',async()=>{
 let allocated=0;const URL={createObjectURL:()=>{allocated++;},revokeObjectURL(){}};
 for(const response of [new Response('{"error":"请先登录舟知"}',{status:401,headers:{'content-type':'application/json'}}),new Response('<html>login</html>',{headers:{'content-type':'text/html'}}),new Response(bytes,{headers:{'content-type':mime,'content-length':'10'}}),new Response('broken',{headers:{'content-type':mime}})])await assert.rejects(prepareStepOneDownload(url,'规模计算书.xlsx',6,{fetch:async()=>response,URL}));
 await assert.rejects(prepareStepOneDownload('https://example.com/file.xlsx','a.xlsx',6,{URL}));assert.equal(allocated,0);
});
