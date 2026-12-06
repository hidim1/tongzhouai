// Local, authenticated preview. Reuse the actual diagnosis service and read-only manual index.
// Only preview questions are written, in a private temporary workspace.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {randomBytes} from 'node:crypto';
import express from 'express';
const root=path.dirname(fileURLToPath(import.meta.url));
const privateDir=fs.mkdtempSync(path.join(os.tmpdir(),'zhouzhi-nf-view-'));
const cfg=JSON.parse(fs.readFileSync(path.join(os.homedir(),'Library/Application Support/ZhouzhiServer/config/server.json')));
Object.assign(process.env,cfg.environment,{TONGZHOU_DATA_DIR:privateDir});
const {initializeProvider}=await import('../server/provider.mjs');
await initializeProvider();
const {askAI,cancelAI}=await import('../server/preview-ai.mjs');
const {installKnowledgeDiagnosis}=await import('../server/knowledge-diagnosis.mjs');
const app=express(),port=Number(process.argv[2]||18638),host='127.0.0.1:'+port;
const token=randomBytes(32).toString('hex'),session=randomBytes(32).toString('hex');
app.use((req,res,next)=>{
  if(req.get('host')!==host)return res.sendStatus(403);
  res.set({'Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; frame-ancestors 'none'; object-src 'none'"});
  next();
});
app.get('/enter',(req,res)=>{
  if(req.query.key!==token)return res.sendStatus(403);
  res.cookie('zz_nf_preview',session,{httpOnly:true,sameSite:'strict',path:'/api/knowledge'});
  res.set('Cache-Control','no-store').redirect('/');
});
app.use('/api',(req,res,next)=>{
  if(!(req.get('cookie')||'').split(/;\s*/).includes('zz_nf_preview='+session))return res.status(401).json({error:'请从本机预览入口打开。'});
  if(req.method!=='GET'&&(req.get('origin')!=='http://'+host||req.get('X-Tongzhou-Client')!=='workspace'))return res.sendStatus(403);
  res.set('Cache-Control','no-store');next();
});
app.use(express.json({limit:'12kb'}));
installKnowledgeDiagnosis(app,{dataDir:privateDir,knowledgeDir:cfg.storage.dataDir,ask:askAI,cancel:cancelAI});
app.use('/vendor',express.static(path.join(root,'../member-client/companion/vendor')));
app.use('/assets',express.static(path.join(root,'assets')));
for(const name of ['viewer.css','viewer.js','parts.js'])app.get('/'+name,(_req,res)=>res.sendFile(path.join(root,name)));
app.get('/',(_req,res)=>res.sendFile(path.join(root,'index.html')));
app.listen(port,'127.0.0.1',()=>{
  const launcher=process.argv[3];
  if(launcher)fs.writeFileSync(launcher,'<!doctype html><meta charset="utf-8"><meta name="referrer" content="no-referrer"><meta http-equiv="refresh" content="0;url=http://'+host+'/enter?key='+token+'"><title>打开舟知设备预览</title>',{mode:0o600});
  console.log('Ready http://'+host);
});
