import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {MemberPool} from '../server/member-pool.mjs';
import {originalImageRequest,readOriginalImage,verifyWordOriginalImages,originalImageWordPairDraft} from '../server/assistant-original-image.mjs';
import {makeDocument} from '../server/preview-document.mjs';

const jpeg=await fs.readFile(new URL('./fixtures/tiny-picture.jpg',import.meta.url));

test('same-layout pair uses one body and format-neutral titles before independent audit',()=>{
 const word={title:'合成打包提示.docx',format:'docx',body:'COUNT、VERIFY、SEAL',columns:[],rows:[],presentation:null};
 const draft={answer:'准备交付',files:[word]};
 const paired=originalImageWordPairDraft(draft);
 assert.deepEqual(paired.files.map(f=>[f.title,f.format,f.body]),[
  ['合成打包提示','docx',word.body],['合成打包提示','pdf',word.body]
 ]);
 assert.equal(originalImageWordPairDraft(paired),paired);
 assert.deepEqual(draft.files,[word]);
});

test('native Word embeds the selected original and rejects a different image fingerprint',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'zhouzhi-word-original-'));
 t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const p=path.join(root,'original.jpg'),docx=path.join(root,'output.docx');
 await fs.writeFile(p,jpeg);
 const file={id:'original',name:'批准原图.jpg',path:p};
 const images=originalImageRequest('新建Word和同版PDF，正文后完整嵌入批准原图.jpg。',['docx','pdf'],[file]);
 assert.equal(images.samePdf,true);assert.deepEqual(images.files,[file]);
 assert.equal(originalImageRequest('在新建Word里插入一行小标题',['docx'],[file]),null);
 assert.deepEqual(originalImageRequest('正文后嵌入原图',['docx'],[file,{...file,id:'second'}]).files,[]);
 const original=readOriginalImage(file);
 await makeDocument('合成核查','原图在正文后方。',docx,{originalImages:[original]});
 await verifyWordOriginalImages(docx,[original]);
 await assert.rejects(verifyWordOriginalImages(docx,[{...original,sha256:'a'.repeat(64)}]),/字节不一致/);
});

test('real ordinary workspaces save and select exact versions with cross-account isolation',async t=>{
 const data=await fs.mkdtemp(path.join(os.tmpdir(),'zhouzhi-material-workspaces-'));
 const root=path.resolve(import.meta.dirname,'..');
 const pool=new MemberPool({root,data,env:{...process.env,TONGZHOU_NO_AUTO_CONNECT:'1'}});
 t.after(async()=>{pool.close();await fs.rm(data,{recursive:true,force:true});});
 const [a,b]=await Promise.all([
  pool.get({id:'member-'+'1'.repeat(32),username:'zhouzhi12',role:'member'}),
  pool.get({id:'member-'+'2'.repeat(32),username:'zhouzhi06',role:'member'})
 ]);
 async function call(port,route,body,expected=200){
  const form=body instanceof FormData;
  const res=await fetch('http://127.0.0.1:'+port+'/api/preview'+route,{method:body?'POST':'GET',headers:{'X-Tongzhou-Client':'workspace',...(body&&!form?{'Content-Type':'application/json'}:{})},body:form?body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(12000)});
  assert.equal(res.status,expected,route);
  return res.json();
 }
 const start=await call(a,'/sessions',{interactionMode:'work'});
 const upload=new FormData();
 upload.append('files',new Blob(['旧版']),'记录.txt');
 upload.append('files',new Blob(['新版']),'记录.txt');
 const [old,current]=await call(a,'/sessions/'+start.id+'/files',upload);
 const save=async body=>call(a,'/sessions/'+start.id+'/materials/save',body);
 const saved=await save({fileId:old.id,title:'审批记录',source:'来源A',note:'初稿'});
 const second=await save({fileId:current.id,assetId:saved.id,source:'来源B',note:'修订'});
 const retry=await save({fileId:current.id,assetId:saved.id});
 assert.deepEqual(retry,second);
 assert.deepEqual(second.versions.map(v=>v.number),[2,1]);
 const catalog=await call(a,'/materials?q='+encodeURIComponent('审批 来源B'));
 assert.deepEqual(catalog.items,[second]);
 assert.deepEqual((await call(a,'/materials?q='+encodeURIComponent('审批 来源B V2'))).items,[second]);
 assert.equal((await call(a,'/materials?q='+encodeURIComponent('审批 来源B V1'))).items.length,0);
 assert.equal((await call(b,'/materials')).items.length,0);
 const dest=await call(a,'/sessions',{interactionMode:'work'});
 const outsider=await call(b,'/sessions',{interactionMode:'work'});
 const selection={assetId:saved.id,versionId:saved.versions[0].id};
 const f=await call(a,'/sessions/'+dest.id+'/materials/attach',selection);
 assert.equal(f.textPreview,'旧版');assert.equal(f.material.version,1);assert.equal(f.path,undefined);
 assert.equal((await call(a,'/sessions/'+dest.id+'/materials/attach',selection)).id,f.id);
 const download='/materials/'+selection.assetId+'/versions/'+selection.versionId;
 const getRaw=port=>fetch('http://127.0.0.1:'+port+'/api/preview'+download,{headers:{'X-Tongzhou-Client':'workspace'},signal:AbortSignal.timeout(12000)});
 const original=await getRaw(a);
 assert.equal(original.status,200);
 assert.equal(await original.text(),'旧版');
 const forbidden=await getRaw(b);
 assert.equal(forbidden.status,404);
 await forbidden.body?.cancel();
 await call(b,'/sessions/'+outsider.id+'/materials/attach',selection,404);
 await call(b,'/sessions/'+dest.id+'/materials/save',{fileId:old.id,assetId:saved.id},404);
});
