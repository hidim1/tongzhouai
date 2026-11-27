const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('zhouzhiComputer',Object.freeze({connect:value=>ipcRenderer.invoke('zhouzhi-computer:connect',{code:value?.code}),stop:()=>ipcRenderer.invoke('zhouzhi-computer:stop'),status:()=>ipcRenderer.invoke('zhouzhi-computer:status')}));
