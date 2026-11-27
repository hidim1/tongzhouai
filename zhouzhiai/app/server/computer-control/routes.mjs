import express from 'express';import fs from 'node:fs';import path from 'node:path';import {ROOT} from '../config.mjs';import {isMember} from '../member-policy.mjs';import {computerBroker} from './runtime.mjs';
// Native client messages have independent, encrypted, replay-protected authorization.
// No browser cookie, local shell route or cross-origin browser bridge is accepted here.
export function installComputerAgent(app,{broker=computerBroker}={}){
 app.use('/api/computer-agent',express.json({limit:'7mb'}),(req,res,next)=>{res.set({'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});if(isMember()||!broker.enabled||req.get('cookie')||req.get('origin')||req.method!=='POST')return res.status(403).json({error:'电脑操控请求未获授权'});next();});
 app.post('/api/computer-agent/pair',(req,res)=>{try{res.json(broker.pair(req.body));}catch(e){res.status(e.status||400).json({error:e.status===403?e.message:'设备配对未完成'});}});
 app.post('/api/computer-agent/exchange',(req,res)=>{try{res.json(broker.exchange(req.body));}catch(e){res.status(e.status||400).json({error:'电脑连接已停止，请重新连接'});}});
}
export function installAdminComputerRoutes(app,{broker=computerBroker}={}){
 const base='/api/admin/computers';app.use(base,(_req,res,next)=>{if(isMember()||!broker.enabled)return res.status(403).json({error:'仅管理员可使用电脑操控'});next();});
 app.get(base,(_req,res)=>res.json(broker.list()));app.post(base+'/pairings',(_req,res)=>res.json(broker.pairing()));
 app.delete(base+'/:id',(req,res)=>res.json(broker.revoke(req.params.id)));
 app.get(base+'/client/windows',(_req,res)=>{const file=path.join(ROOT,'computer-client-release/舟知管理员电脑助手-Windows-x64.zip');if(!fs.existsSync(file))return res.status(503).json({error:'Windows 本机组件正在准备'});res.set('Cache-Control','private, no-store');res.download(file,'舟知管理员电脑助手-Windows-x64.zip');});
}
