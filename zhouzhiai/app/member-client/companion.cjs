const fs=require('node:fs'),path=require('node:path');
const {pathToFileURL}=require('node:url');
function cleanKnowledgeTips(value){
 try{
  if(!Array.isArray(value)||value.length>5000||JSON.stringify(value).length>6000000)return [];
  return value.filter(t=>t&&/^[a-f0-9]{24}$/.test(t.id)&&typeof t.text==='string'&&t.text.length>=(t.kind==='curated'?1:12)&&t.text.length<=(t.kind==='curated'?200:110)&&typeof t.title==='string'&&t.title.length<=250&&typeof t.label==='string'&&t.label.length<=80&&['spoken','expanded'].every(k=>t[k]===undefined||typeof t[k]==='string'&&t[k].length<=10000)&&(t.kind!=='curated'||typeof t.subject==='string'&&t.subject.length<=1200&&typeof t.details==='string'&&t.details.length<=10000&&typeof t.headline==='string'&&t.headline.length<=200&&typeof t.topic==='string'&&t.topic.length<=30)).map(t=>({...t.kind==='curated'?{id:t.id,text:t.text,title:t.title,label:t.label,kind:'curated',subject:t.subject,details:t.details,headline:t.headline,topic:t.topic}:{id:t.id,text:t.text,title:t.title,label:t.label},...(t.spoken?{spoken:t.spoken}:{}),...(t.expanded?{expanded:t.expanded}:{})}));
 }catch{return [];}
}
const SIZE={width:360,height:480};
function workspaceSender(event,window,origin){try{return event.sender===window.webContents&&event.senderFrame===window.webContents.mainFrame&&new URL(event.senderFrame.url).origin===origin&&['/','/index.html'].includes(new URL(event.senderFrame.url).pathname);}catch{return false;}}
function clampPosition(point,displays){
 const areas=displays.map(d=>d.workArea);let area=areas.find(a=>point.x>=a.x&&point.x<a.x+a.width&&point.y>=a.y&&point.y<a.y+a.height)||areas[0];
 if(!area)return{x:0,y:0};return{x:Math.round(Math.max(area.x,Math.min(point.x,area.x+area.width-SIZE.width))),y:Math.round(Math.max(area.y,Math.min(point.y,area.y+area.height-SIZE.height)))};
}
function createCompanion({app,BrowserWindow,Tray,Menu,ipcMain,screen,mainWindow,origin,root=__dirname}){
 const file=path.join(app.getPath('userData'),'companion.json'),page=pathToFileURL(path.join(root,'companion/index.html')).href;
 let saved={};try{const value=JSON.parse(fs.readFileSync(file));if(typeof value.visible==='boolean')saved.visible=value.visible;if(typeof value.knowledgeTips==='boolean')saved.knowledgeTips=value.knowledgeTips;if(typeof value.greetings==='boolean')saved.greetings=value.greetings;if(typeof value.proactiveBubbles==='boolean')saved.proactiveBubbles=value.proactiveBubbles;if(typeof value.resting==='boolean')saved.resting=value.resting;if(Array.isArray(value.greetingsSeen))saved.greetingsSeen=value.greetingsSeen;if(Array.isArray(value.seenTipIds))saved.seenTipIds=value.seenTipIds;if(Number.isFinite(value.x)&&Number.isFinite(value.y))Object.assign(saved,{x:value.x,y:value.y});}catch{}
 const area=screen.getPrimaryDisplay().workArea,initial=clampPosition(Number.isFinite(saved.x)?saved:{x:area.x+area.width-SIZE.width-12,y:area.y+area.height-SIZE.height-8},screen.getAllDisplays());
 const pet=new BrowserWindow({...SIZE,...initial,transparent:true,frame:false,resizable:false,skipTaskbar:true,alwaysOnTop:true,hasShadow:false,show:false,title:'舟知桌面助手',backgroundColor:'#00000000',webPreferences:{preload:path.join(root,'companion-preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true,webSecurity:true,devTools:false,partition:'zhouzhi-companion-local'}});
 let tips=[],engaged=false,tipsEnabled=saved.knowledgeTips!==false,greetingsEnabled=saved.greetings!==false,greetingsSeen=Array.isArray(saved.greetingsSeen)?saved.greetingsSeen.filter(v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}:(morning|noon|afternoon|evening|night)$/.test(v)).slice(-30):[];
 let seenTipIds=Array.isArray(saved.seenTipIds)?saved.seenTipIds.filter(id=>typeof id==='string'&&/^[a-f0-9]{24}$/.test(id)).slice(-5000):[];
 let proactiveBubbles=saved.proactiveBubbles!==false,resting=saved.resting===true;
 let destroyed=false,visible=saved.visible!==false,state='idle',mode='chat',known=null,finishTimer,moveTimer,drag=null,ignoring=false;const pending=new Map();
 const save=()=>{if(destroyed)return;try{const p=pet.getPosition(),tmp=file+'.next';fs.writeFileSync(tmp,JSON.stringify({visible,x:p[0],y:p[1],knowledgeTips:tipsEnabled,greetings:greetingsEnabled,greetingsSeen,seenTipIds,proactiveBubbles,resting}),{mode:0o600});fs.renameSync(tmp,file);}catch{}};
 const local=event=>{try{return event.sender===pet.webContents&&event.senderFrame===pet.webContents.mainFrame&&event.senderFrame.url===page;}catch{return false;}};
 // The local mascot may read this single bundled model, never a caller-supplied path.
 let modelRead;
 ipcMain.handle('zhouzhi-companion:model',async event=>{
  if(!local(event))throw Error('请求无效');
  modelRead??=fs.promises.readFile(path.join(root,'companion/assets/zhouzhi-v18.glb')).then(bytes=>{
   if(bytes.length<20||bytes.length>64000000||bytes.toString('ascii',0,4)!=='glTF'||bytes.readUInt32LE(4)!==2||bytes.readUInt32LE(8)!==bytes.length)throw Error('形象文件无效');
   return new Uint8Array(bytes);
  });
  return modelRead;
 });
 const push=(withTips=false)=>{if(!destroyed&&!pet.webContents.isDestroyed())pet.webContents.send('zhouzhi-companion:state',{state,mode,...(withTips?{tips,seenTipIds}:{}),tipsEnabled,greetingsEnabled,greetingsSeen,engaged,proactiveBubbles,resting});};
 const open=()=>{if(!mainWindow.isDestroyed()){mainWindow.restore();mainWindow.show();mainWindow.focus();}};
 const show=()=>{const p=pet.getPosition(),point=clampPosition({x:p[0],y:p[1]},screen.getAllDisplays());pet.setPosition(point.x,point.y);visible=true;pet.showInactive();save();};const hide=()=>{visible=false;pet.hide();save();};
 const tray=new Tray(path.join(root,'icon.png'));tray.setToolTip('舟知');
 const menu=()=>Menu.buildFromTemplate([{label:'打开舟知',click:open},{label:visible?'隐藏桌面助手':'显示桌面助手',click:()=>{visible?hide():show();refreshMenu();}},{type:'separator'},{label:'主动说话',type:'checkbox',checked:proactiveBubbles,click:()=>{proactiveBubbles=!proactiveBubbles;save();push();refreshMenu();}},{label:'知识推送',type:'checkbox',checked:tipsEnabled,click:()=>{tipsEnabled=!tipsEnabled;save();push();refreshMenu();}},{label:'日常问候',type:'checkbox',checked:greetingsEnabled,click:()=>{greetingsEnabled=!greetingsEnabled;save();push();refreshMenu();}},{label:'安静陪伴',type:'checkbox',checked:resting,click:()=>{resting=!resting;save();push();refreshMenu();}},{type:'separator'},{label:'退出舟知',click:()=>app.quit()}]);
 const refreshMenu=()=>tray.setContextMenu(menu());refreshMenu();tray.on('double-click',open);tray.on('click',open);
 const on=(channel,fn)=>{ipcMain.on(channel,fn);handlers.push([channel,fn]);};const handlers=[];
 on('zhouzhi-companion:action',(event,value)=>{if(!local(event))return;if(value==='tips'){tipsEnabled=!tipsEnabled;save();push();}else if(value==='greetings'){greetingsEnabled=!greetingsEnabled;save();push();}else if(value==='tip-cycle-reset'){seenTipIds=[];save();}else if(typeof value==='string'&&/^tipseen:[a-f0-9]{24}$/.test(value)){const id=value.slice(8);if(tips.some(t=>t.id===id)){seenTipIds=[...new Set([...seenTipIds,id])].slice(-5000);save();}}else if(typeof value==='string'&&/^greet:\d{4}-\d{2}-\d{2}:(morning|noon|afternoon|evening|night)$/.test(value)){greetingsSeen=[...new Set([...greetingsSeen,value.slice(6)])].slice(-30);save();push();}else if(value==='open')open();else if(value==='hide'){hide();refreshMenu();}else if(value==='menu')menu().popup({window:pet});});
 on('zhouzhi-companion:mouse',(event,value)=>{if(!local(event)||typeof value!=='boolean'||value===ignoring)return;ignoring=value;pet.setIgnoreMouseEvents(value,{forward:true});});
 on('zhouzhi-companion:drag',(event,value)=>{if(!local(event))return;
  if(value==='start'){drag={cursor:screen.getCursorScreenPoint(),position:pet.getPosition()};}
  else if(value==='move'&&drag){const cursor=screen.getCursorScreenPoint(),p=clampPosition({x:drag.position[0]+cursor.x-drag.cursor.x,y:drag.position[1]+cursor.y-drag.cursor.y},screen.getAllDisplays());pet.setPosition(p.x,p.y);}
  else if(value==='end'){drag=null;clearTimeout(moveTimer);moveTimer=setTimeout(save,200);}
 });
 on('zhouzhi-companion:status',(event,value)=>{if(!workspaceSender(event,mainWindow,origin())||!value||typeof value.busy!=='boolean'||!['chat','work'].includes(value.mode)||!Array.isArray(value.completed)||value.completed.length>100||value.completed.some(x=>typeof x!=='string'||x.length>160))return;
  if(value.tips!==undefined)tips=cleanKnowledgeTips(value.tips);engaged=value.engaged===true;
  mode=value.mode;const ids=new Set(value.completed),fresh=known&&value.completed.some(id=>!known.has(id));known=ids;
  if(value.busy){clearTimeout(finishTimer);state='thinking';}else if(fresh){clearTimeout(finishTimer);state='complete';finishTimer=setTimeout(()=>{state='idle';push();},5000);}else if(state!=='complete')state='idle';
  push(value.tips!==undefined);
 });
 on('zhouzhi-companion:ack',(event,value)=>{if(!workspaceSender(event,mainWindow,origin())||!value||typeof value.id!=='string')return;const item=pending.get(value.id);if(!item)return;clearTimeout(item.timer);pending.delete(value.id);item.resolve({ok:value.ok===true,...(value.ok===true?{}:{error:'消息暂未发送，请打开舟知查看后重试。'})});});
 ipcMain.handle('zhouzhi-companion:send',async(event,value)=>{
  if(!local(event)||!value||typeof value.text!=='string'||!value.text.trim()||value.text.length>12000||!['chat','work'].includes(value.mode)||!/^[a-zA-Z0-9_-]{8,100}$/.test(value.id||''))return{ok:false,error:'请输入消息后重试。'};
  if(pending.has(value.id))return{ok:false,error:'消息正在发送，请稍候。'};if(pending.size>=3)return{ok:false,error:'请等待上一条消息发送。'};
  let url;try{url=new URL(mainWindow.webContents.getURL());}catch{}
  if(!url||url.origin!==origin()||!['/','/index.html'].includes(url.pathname)){open();return{ok:false,error:'请先在舟知主界面登录。'};}
  return new Promise(resolve=>{const timer=setTimeout(()=>{pending.delete(value.id);resolve({ok:false,error:'暂未收到发送确认，请打开舟知查看。'});},15000);pending.set(value.id,{resolve,timer});mainWindow.webContents.send('zhouzhi-companion:compose',{id:value.id,text:value.text.trim(),mode:value.mode});});
 });
 pet.webContents.setWindowOpenHandler(()=>({action:'deny'}));pet.webContents.on('will-navigate',(event,url)=>{if((event.url||url)!==page)event.preventDefault();});pet.webContents.on('will-redirect',event=>event.preventDefault());
 pet.webContents.session.setPermissionRequestHandler((_w,_p,cb)=>cb(false));pet.webContents.session.webRequest.onBeforeRequest((details,callback)=>callback({cancel:!(details.url.startsWith(pathToFileURL(path.join(root,'companion')+path.sep).href)||(['image','xhr'].includes(details.resourceType)&&details.url.startsWith('blob:')))}));
 pet.webContents.on('did-finish-load',()=>{push(true);if(visible)pet.showInactive();});pet.on('close',event=>{if(!destroyed){event.preventDefault();hide();refreshMenu();}});
 pet.setIgnoreMouseEvents(true,{forward:true});ignoring=true;
 pet.loadFile(path.join(root,'companion/index.html')).catch(()=>{hide();});
 const reset=()=>{tips=[];engaged=false;known=null;state='idle';mode='chat';clearTimeout(finishTimer);for(const {resolve,timer} of pending.values()){clearTimeout(timer);resolve({ok:false,error:'请先登录舟知。'});}pending.clear();if(!destroyed)pet.webContents.send('zhouzhi-companion:state',{state,mode,reset:true});};
 const onNavigate=()=>{try{if(new URL(mainWindow.webContents.getURL()).pathname!=='/')reset();}catch{reset();}};mainWindow.webContents.on('did-navigate',onNavigate);
 return{show(){show();refreshMenu();},hide(){hide();refreshMenu();},open,reset,destroy(){if(destroyed)return;save();destroyed=true;clearTimeout(finishTimer);clearTimeout(moveTimer);for(const {resolve,timer} of pending.values()){clearTimeout(timer);resolve({ok:false,error:'舟知已退出。'});}pending.clear();for(const [channel,fn] of handlers)ipcMain.removeListener(channel,fn);ipcMain.removeHandler('zhouzhi-companion:send');ipcMain.removeHandler('zhouzhi-companion:model');mainWindow.webContents.removeListener('did-navigate',onNavigate);pet.destroy();tray.destroy();}};
}
module.exports={createCompanion,workspaceSender,clampPosition,cleanKnowledgeTips};
