const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('zhouzhiLogin',Object.freeze({
 read:()=>ipcRenderer.invoke('zhouzhi-login:read'),
 save:value=>ipcRenderer.invoke('zhouzhi-login:save',{username:value?.username,password:value?.password}),
 clear:()=>ipcRenderer.invoke('zhouzhi-login:clear')
}));

contextBridge.exposeInMainWorld('zhouzhiCompanion',Object.freeze({
 protocolVersion:2,
 status:value=>ipcRenderer.send('zhouzhi-companion:status',{busy:value?.busy===true,mode:value?.mode,completed:value?.completed,tips:value?.tips,engaged:value?.engaged===true}),
 acknowledge:value=>ipcRenderer.send('zhouzhi-companion:ack',{id:value?.id,ok:value?.ok===true}),
 onCompose:callback=>{const handler=(_event,value)=>callback(value);ipcRenderer.on('zhouzhi-companion:compose',handler);return()=>ipcRenderer.removeListener('zhouzhi-companion:compose',handler);}
}));
