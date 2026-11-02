import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {MemberPool} from '../server/member-pool.mjs';
test('ordinary member without budget entitlement can preview/download its assistant image, but cannot preview budget or foreign outputs',async()=>{
 const data=fs.mkdtempSync(path.join(os.tmpdir(),'zhouzhi-image-http-')),user={id:'member-'+'b'.repeat(32),username:'zhouzhi12',role:'member'},scope=path.join(data,'members',user.id),out=path.join(scope,'preview','outputs');fs.mkdirSync(out,{recursive:true});
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=','base64'),file=path.join(out,'image.png');fs.writeFileSync(file,png);
 const f={id:'image-test',name:'test.png',path:file,mediaType:'image/png',previewUrl:'/api/preview/outputs/image-test/preview',url:'/api/preview/outputs/image-test'};
 fs.writeFileSync(path.join(scope,'workspace.json'),JSON.stringify({version:2,brand:'舟知',projects:[],jobs:[],sessions:[]}));fs.writeFileSync(path.join(scope,'preview','preview.json'),JSON.stringify({sessions:[],jobs:[{id:'j',type:'general',sessionId:'s',status:'completed',files:[f]},{id:'budget',type:'scheme-documents',projectId:'p',status:'completed',files:[{...f,id:'budget-image'}]}],versions:[],images:[]}));
 const pool=new MemberPool({root:path.resolve(import.meta.dirname,'..'),data,env:{...process.env,TONGZHOU_NO_AUTO_CONNECT:'1'}});
 try{const port=await pool.get(user),base='http://127.0.0.1:'+port;let r=await fetch(base+f.previewUrl);assert.equal(r.status,200);assert.match(r.headers.get('content-type'),/image\/png/);assert.match(r.headers.get('content-disposition'),/inline/);assert.deepEqual(Buffer.from(await r.arrayBuffer()),png);
 r=await fetch(base+f.url);assert.equal(r.status,200);assert.match(r.headers.get('content-disposition'),/attachment/);await r.arrayBuffer();
 for(const u of ['/api/preview/outputs/budget-image/preview','/api/preview/outputs/foreign/preview']){r=await fetch(base+u);assert.equal(r.status,403);await r.text();}
 }finally{const children=[...pool.workers.values()].map(r=>r.child);pool.close();await Promise.all(children.map(c=>c.exitCode!==null?Promise.resolve():new Promise(resolve=>c.once('exit',resolve))));fs.rmSync(data,{recursive:true,force:true});}
});
