import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import os from 'node:os';import{createRequire}from'node:module';import{randomBytes,createCipheriv,createDecipheriv,createHash}from'node:crypto';
import vm from'node:vm';import{EventEmitter}from'node:events';
const require=createRequire(import.meta.url),{installationIdentity,prepareLegacyEncryption}=require('../member-client/installation.cjs');
const hash=f=>createHash('sha256').update(fs.readFileSync(f)).digest('hex');
function storage(directory){
 const key=Buffer.from(JSON.parse(fs.readFileSync(path.join(directory,'Local State'))).os_crypt.encrypted_key,'base64');
 return{encryptString(value){const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);return Buffer.concat([iv,...[cipher.update(value,'utf8'),cipher.final()],cipher.getAuthTag()]);},decryptString(bytes){const decipher=createDecipheriv('aes-256-gcm',key,bytes.subarray(0,12));decipher.setAuthTag(bytes.subarray(-16));return Buffer.concat([decipher.update(bytes.subarray(12,-16)),decipher.final()]).toString();}};
}
test('恢复旧授权必须先继承其加密上下文；能修复失败启动留下的新密钥而不重置激活',t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'zhouzhi-crypt-profile-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));const legacy=path.join(root,'legacy'),next=path.join(root,'new');
 for(const dir of[legacy,next]){fs.mkdirSync(dir);fs.writeFileSync(path.join(dir,'Local State'),JSON.stringify({os_crypt:{encrypted_key:randomBytes(32).toString('base64')},preserve:'profile-setting'}));}
 const identity=installationIdentity(legacy,storage(legacy));const identityHash=hash(path.join(legacy,'installation.enc')),stateHash=hash(path.join(legacy,'Local State'));
 assert.throws(()=>installationIdentity(next,storage(next),{legacyDirectory:legacy}),'直接复制旧密文无法用新配置解密');
 assert.equal(prepareLegacyEncryption(next,legacy).restored,true);
 assert.equal(installationIdentity(next,storage(next),{legacyDirectory:legacy}),identity);
 assert.equal(hash(path.join(legacy,'installation.enc')),identityHash);assert.equal(hash(path.join(legacy,'Local State')),stateHash);
 assert.equal(JSON.parse(fs.readFileSync(path.join(next,'Local State'))).preserve,'profile-setting');
 assert.equal(fs.readdirSync(next).filter(n=>n.startsWith('Local State.before-authorization-repair-')).length,1);
 assert.equal(prepareLegacyEncryption(next,legacy).restored,false);assert.equal(installationIdentity(next,storage(next)),identity);
});
test('已有独立授权或损坏的来源配置不会被静默覆盖，旧配置从不写入',t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'zhouzhi-crypt-preserve-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));const old=path.join(root,'old'),next=path.join(root,'next');
 for(const dir of[old,next]){fs.mkdirSync(dir);fs.writeFileSync(path.join(dir,'Local State'),JSON.stringify({os_crypt:{encrypted_key:randomBytes(32).toString('base64')}}));installationIdentity(dir,storage(dir));}
 const before=hash(path.join(next,'Local State'));assert.equal(prepareLegacyEncryption(next,old).restored,false);assert.equal(hash(path.join(next,'Local State')),before);
 const fresh=path.join(root,'fresh');fs.mkdirSync(fresh);fs.writeFileSync(path.join(old,'Local State'),'corrupt');assert.throws(()=>prepareLegacyEncryption(fresh,old));assert.equal(fs.existsSync(path.join(fresh,'installation.enc')),false);assert.equal(fs.readFileSync(path.join(old,'Local State'),'utf8'),'corrupt');
});
test('启动入口在ready前恢复密钥，沿用旧身份并加载公网登录页；诊断日志不含授权内容',async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'zhouzhi-main-start-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const legacy=path.join(root,'舟知'),next=path.join(root,'舟知-Mac服务'),client=path.join(root,'client');
 for(const dir of[legacy,next,client])fs.mkdirSync(dir);
 for(const dir of[legacy,next])fs.writeFileSync(path.join(dir,'Local State'),JSON.stringify({os_crypt:{encrypted_key:randomBytes(32).toString('base64')}}));
 const identity=installationIdentity(legacy,storage(legacy)),before=hash(path.join(legacy,'Local State'));
 const deployment={origins:['http://183.251.86.5:18443','http://192.168.10.164:18443']};fs.writeFileSync(path.join(client,'deployment.json'),JSON.stringify(deployment));
 const paths={appData:root,userData:path.join(root,'default'),sessionData:path.join(root,'default'),downloads:root},calls={errors:[],load:[],proxy:null};
 const app=new EventEmitter();Object.assign(app,{setName(){},getPath:k=>paths[k],setPath:(k,v)=>paths[k]=v,setAppUserModelId:v=>calls.appId=v,requestSingleInstanceLock:()=>true,whenReady:()=>Promise.resolve(),setAboutPanelOptions(){},quit:()=>calls.quit=true});
 const session=new EventEmitter();Object.assign(session,{setProxy:async value=>calls.proxy=value,setPermissionRequestHandler(){},webRequest:{onBeforeSendHeaders(_filter,callback){calls.headers=callback;},onBeforeRequest(callback){calls.request=callback;}}});
 class Window extends EventEmitter{constructor(){super();const contents=new EventEmitter();Object.assign(contents,{session,setWindowOpenHandler(){},getURL:()=>calls.load.at(-1),isDestroyed:()=>false});this.webContents=contents;}async loadURL(url){calls.load.push(url);}setTitle(){}restore(){}show(){}focus(){}}
 const electron={app,BrowserWindow:Window,Menu:{buildFromTemplate:v=>v,setApplicationMenu:v=>calls.menu=v},dialog:{showErrorBox:(_title,message)=>calls.errors.push(message)},safeStorage:{isEncryptionAvailable:()=>true,decryptString:bytes=>storage(paths.sessionData).decryptString(bytes),encryptString:value=>storage(paths.sessionData).encryptString(value)},ipcMain:{handle(){}},shell:{}};
 const source=fs.readFileSync(new URL('../member-client/main.cjs',import.meta.url),'utf8');
 vm.runInNewContext(source,{require:name=>name==='electron'?electron:name==='./endpoint.cjs'?{selectEndpoint:async()=>deployment.origins[0]}:name.startsWith('./')?require('../member-client/'+name.slice(2)):require(name),__dirname:client,process:{platform:'win32'},console,URL,Buffer});
 for(let i=0;i<100&&!calls.load.length&&!calls.quit;i++)await new Promise(r=>setTimeout(r,5));
 assert.deepEqual(calls.errors,[]);assert.equal(calls.quit,undefined);assert.deepEqual(calls.load,[deployment.origins[0]+'/member']);assert.equal(paths.sessionData,next);
 assert.equal(installationIdentity(next,storage(next)),identity);assert.equal(hash(path.join(legacy,'Local State')),before);assert.equal(calls.proxy.mode,'direct');assert.equal(calls.appId,'cn.crossflow.zhouzhi.macserver.member');
 const log=fs.readFileSync(path.join(next,'startup.log'),'utf8');assert.ok(!log.includes(identity));assert.match(log,/workspace-loading|ready/);
 // Explicit labels survive an English Electron/Windows locale; native roles
 // still provide their standard edit operations and keyboard shortcuts.
 const edit=calls.menu.find(item=>item.label==='编辑').submenu.filter(item=>item.role);
 assert.deepEqual(Array.from(edit,item=>[item.role,item.label]),[['undo','撤销'],['redo','重做'],['cut','剪切'],['copy','复制'],['paste','粘贴'],['selectAll','全选']]);
});
