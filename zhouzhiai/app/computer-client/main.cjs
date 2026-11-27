const {app,BrowserWindow,Menu,Tray,dialog,ipcMain,globalShortcut}=require('electron'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {createControlConnection}=require('./connection.cjs'),{WindowsDriver}=require('./native.cjs');
const deployment=require('./deployment.json');let window,tray,connection,state={connected:false},origin;
app.setName('舟知管理员电脑助手');app.setAppUserModelId('cn.crossflow.zhouzhi.admincomputer');
if(!app.requestSingleInstanceLock())app.quit();else app.whenReady().then(start).catch(()=>{dialog.showErrorBox('舟知','管理员电脑助手未能启动，请重新打开。');app.quit();});
app.on('second-instance',()=>{window?.show();window?.focus();});
function sender(event){try{const u=new URL(event.senderFrame.url);return event.sender===window.webContents&&event.senderFrame===window.webContents.mainFrame&&u.origin===origin&&u.pathname==='/';}catch{return false;}}
async function authorize(){try{const r=await window.webContents.session.fetch(origin+'/api/bootstrap',{cache:'no-store',redirect:'error',credentials:'include'});return r.ok&&(await r.json()).role==='admin';}catch{return false;}}
async function changeOrigin(next){await connection?.stop();origin=next;await window.loadURL(origin+'/login');}
function menu(){return Menu.buildFromTemplate([{label:'打开舟知管理员',click:()=>{window.show();window.focus();}},{label:state.connected?'停止本机控制':'本机控制未连接',enabled:state.connected,click:()=>void connection?.stop()},{type:'separator'},...deployment.origins.map((o,i)=>({label:i===0?'公网入口':'局域网入口',type:'radio',checked:o===origin,click:()=>void changeOrigin(o)})),{type:'separator'},{label:'退出',click:()=>app.quit()}]);}
async function start(){
 if(process.platform!=='win32')throw Error('Windows only');origin=deployment.origins[0];
 window=new BrowserWindow({title:'舟知管理员电脑助手',width:1400,height:930,minWidth:960,minHeight:680,icon:path.join(__dirname,'icon.ico'),webPreferences:{nodeIntegration:false,contextIsolation:true,sandbox:true,webSecurity:true,devTools:false,preload:path.join(__dirname,'preload.cjs'),partition:'persist:zhouzhi-admincomputer'}});
 const session=window.webContents.session;session.setPermissionRequestHandler((_w,_p,cb)=>cb(false));
 session.webRequest.onBeforeRequest((d,callback)=>{let allowed=false;try{allowed=deployment.origins.includes(new URL(d.url).origin);}catch{}callback({cancel:!allowed});});
 window.webContents.setWindowOpenHandler(()=>({action:'deny'}));window.webContents.on('will-navigate',(e,url)=>{try{if(!deployment.origins.includes(new URL(url).origin))e.preventDefault();else if(new URL(url).origin!==origin||new URL(url).pathname!=='/')void connection?.stop('已离开管理员工作区');}catch{e.preventDefault();}});
 window.webContents.on('did-navigate',()=>{try{if(new URL(window.webContents.getURL()).pathname!=='/')void connection?.stop('已退出管理员工作区');}catch{void connection?.stop();}});
 tray=new Tray(path.join(__dirname,'icon.ico'));const refresh=()=>{tray.setToolTip(state.connected?'舟知：本机电脑控制已连接，可随时停止':'舟知管理员电脑助手');tray.setContextMenu(menu());};refresh();tray.on('double-click',()=>{window.show();window.focus();});
 ipcMain.handle('zhouzhi-computer:connect',async(event,value)=>{
  if(!sender(event)||!await authorize()||typeof value?.code!=='string'||!/^[A-Za-z0-9_-]{32}$/.test(value.code))throw Error('仅管理员可连接本机');
  const answer=await dialog.showMessageBox(window,{type:'question',title:'连接这台 Windows 电脑',message:'允许舟知在本次授权期间查看屏幕并操作鼠标和键盘？',detail:'只用于管理员明确发起的电脑操作任务，30分钟后到期。请先关闭不希望被看到的窗口。托盘“停止本机控制”或 Ctrl+Alt+Shift+F12 可立即停止。退出管理员账号后停止连接。',buttons:['取消','连接本机'],defaultId:0,cancelId:0});if(answer.response!==1)throw Error('本机未同意连接');
  await connection?.stop();connection=createControlConnection({origin,publicKey:deployment.serverPublicKey,name:os.hostname().slice(0,80),authorize,native:new WindowsDriver(),onState:value=>{state=value;refresh();}});return connection.connect(value.code);
 });
 ipcMain.handle('zhouzhi-computer:stop',async event=>{if(!sender(event))throw Error('请求无效');await connection?.stop();return{ok:true};});ipcMain.handle('zhouzhi-computer:status',event=>{if(!sender(event))throw Error('请求无效');return state;});
 if(!globalShortcut.register('CommandOrControl+Alt+Shift+F12',()=>void connection?.stop('已通过本机快捷键停止')))throw Error('停止快捷键未能注册');
 Menu.setApplicationMenu(Menu.buildFromTemplate([{label:'舟知管理员',submenu:menu()},{label:'编辑',submenu:[{role:'undo'},{role:'redo'},{role:'cut'},{role:'copy'},{role:'paste'},{role:'selectAll'}]}]));
 window.on('closed',()=>{void connection?.stop();app.quit();});app.on('before-quit',()=>{connection?.stop();globalShortcut.unregisterAll();tray?.destroy();});
 await window.loadURL(origin+'/login');
}
