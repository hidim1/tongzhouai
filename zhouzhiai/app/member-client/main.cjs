const {app,BrowserWindow,Menu,dialog,safeStorage,ipcMain,shell,Tray,screen}=require('electron');
const {createCredentialStore,isLoginSender}=require('./credentials.cjs');
const {installNavigation}=require('./navigation.cjs');
const {installationIdentity,prepareLegacyEncryption}=require('./installation.cjs');
const {selectEndpoint}=require('./endpoint.cjs');
const {createCompanion}=require('./companion.cjs');
const fs=require('node:fs');
const path=require('node:path');
const deploymentFile=path.join(__dirname,'deployment.json');
const deployment=fs.existsSync(deploymentFile)?JSON.parse(fs.readFileSync(deploymentFile,'utf8')):null;
let origin='http://36.140.247.61:18082';
let window,companion,quitting=false;
app.on('before-quit',()=>{quitting=true;companion?.destroy();});
let startupPhase='initializing',preparationError;
app.setName('舟知');
if(deployment){
 const profile=path.join(app.getPath('appData'),'舟知-Mac服务');fs.mkdirSync(profile,{recursive:true});
 app.setPath('userData',profile);app.setPath('sessionData',profile);
 if(process.platform==='win32')try{startupPhase='authorization-profile';prepareLegacyEncryption(profile,path.join(app.getPath('appData'),'舟知'));}catch(error){preparationError=error;}
}
function logStartup(event,error){
 try{fs.appendFileSync(path.join(app.getPath('userData'),'startup.log'),JSON.stringify({at:new Date().toISOString(),phase:startupPhase,event,...(error?{errorType:error.name||'Error',errorCode:/^[A-Z0-9_]+$/.test(error.code||'')?error.code:'STARTUP_FAILED'}:{})})+'\n',{mode:0o600});}catch{}
}
function startupFailed(error){
 logStartup('failed',error);
 const message=startupPhase.startsWith('authorization')?'原设备授权暂时无法读取，激活状态未被重置。请保留原客户端并联系管理员。':startupPhase==='entry-selection'||startupPhase==='workspace-loading'?'暂时无法连接工作区，请检查网络后重试。':'本机安全存储暂不可用，请重启电脑后重试或联系管理员。';
 dialog.showErrorBox('舟知',message);app.quit();
}
if(process.platform==='win32')app.setAppUserModelId(deployment?'cn.crossflow.zhouzhi.macserver.member':'cn.crossflow.zhouzhi.member');
if(!app.requestSingleInstanceLock())app.quit();
else{
 app.on('second-instance',()=>{if(window){window.restore();window.show();window.focus();}});
 app.whenReady().then(()=>{if(preparationError)throw preparationError;return start();}).catch(startupFailed);
}
async function start(){
 app.setAboutPanelOptions({applicationName:'舟知',applicationVersion:'1.0'});
 startupPhase='secure-storage';logStartup('starting');
 if(!safeStorage.isEncryptionAvailable())throw new Error('安全存储不可用');
 startupPhase='authorization';
 const installation=installationIdentity(app.getPath('userData'),safeStorage,{...(deployment&&process.platform==='win32'?{legacyDirectory:path.join(app.getPath('appData'),'舟知')}: {})});
 if(!/^[a-f0-9]{64}$/.test(installation))throw new Error('安装授权不可用');
 logStartup('ready');startupPhase='entry-selection';
 if(deployment)origin=await selectEndpoint(deployment);
 window=new BrowserWindow({width:1440,height:960,minWidth:920,minHeight:680,title:'舟知',backgroundColor:'#edf3f8',icon:path.join(__dirname,'icon.png'),webPreferences:{nodeIntegration:false,contextIsolation:true,sandbox:true,webSecurity:true,devTools:false,preload:path.join(__dirname,'preload.cjs'),partition:'persist:zhouzhi-member'}});
 const credentials=createCredentialStore(app.getPath('userData'),safeStorage);
 for(const [operation,handle] of [['read',()=>credentials.read()],['save',value=>credentials.save(value)],['clear',()=>credentials.clear()]])ipcMain.handle('zhouzhi-login:'+operation,(event,value)=>{if(!isLoginSender(event,window.webContents,origin))throw Error('请求无效');try{return handle(value);}catch{throw Error('本机账号保存失败，请重试');}});
 const session=window.webContents.session;
 // Only this authenticated service session bypasses system/browser proxies.
 // AI traffic remains on the server and other applications keep their settings.
 if(deployment)await session.setProxy({mode:'direct'});
 session.setPermissionRequestHandler((_web,_permission,callback)=>callback(false));
 session.webRequest.onBeforeSendHeaders({urls:(deployment?.origins||[origin]).map(v=>v+'/*')},(details,callback)=>{callback({requestHeaders:new URL(details.url).origin===origin?{...details.requestHeaders,'X-Zhouzhi-Installation':installation}:details.requestHeaders});});
 session.webRequest.onBeforeRequest((details,callback)=>{let allowed=false;try{allowed=new URL(details.url).origin===origin||details.url.startsWith('devtools://');}catch{}callback({cancel:!allowed});});
 installNavigation({window,origin:()=>origin,shell,dialog});
 window.webContents.on('page-title-updated',event=>{event.preventDefault();window.setTitle('舟知');});
 session.on('will-download',(_event,item)=>{item.setSaveDialogOptions({title:'保存舟知成果',defaultPath:path.join(app.getPath('downloads'),path.basename(item.getFilename()))});});
 let reconnecting=false;
 const reconnect=async()=>{if(reconnecting)return;reconnecting=true;try{if(deployment)origin=await selectEndpoint(deployment);await window.loadURL(origin+'/member');}catch{dialog.showErrorBox('舟知','暂时无法连接工作区，请检查网络后重试。');}finally{reconnecting=false;}};
 Menu.setApplicationMenu(Menu.buildFromTemplate([{label:'舟知',submenu:[{label:'刷新',click:()=>deployment?reconnect():window.webContents.reload()},{label:'显示桌面助手',click:()=>companion?.show()},{label:'退出',role:'quit'}]},{label:'编辑',submenu:[{label:'撤销',role:'undo'},{label:'重做',role:'redo'},{type:'separator'},{label:'剪切',role:'cut'},{label:'复制',role:'copy'},{label:'粘贴',role:'paste'},{label:'全选',role:'selectAll'}]}]));
 window.webContents.on('did-fail-load',(_event,code,_description,_url,isMainFrame)=>{if(isMainFrame&&code!==-3)dialog.showErrorBox('舟知','暂时无法连接工作区，请检查网络后点击“舟知 → 刷新”。');});
 startupPhase='workspace-loading';await window.loadURL(origin+'/member');startupPhase='ready';logStartup('ready');
 window.on('close',event=>{if(companion&&!quitting){event.preventDefault();window.hide();}});
 window.on('closed',()=>{window=null;});
 if(typeof Tray==='function'&&screen?.getAllDisplays)try{companion=createCompanion({app,BrowserWindow,Tray,Menu,ipcMain,screen,mainWindow:window,origin:()=>origin});}catch(error){logStartup('companion-unavailable',error);}
}
app.on('window-all-closed',()=>app.quit());
