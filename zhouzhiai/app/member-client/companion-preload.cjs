const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('zhouzhiPet',Object.freeze({
 loadModel:()=>ipcRenderer.invoke('zhouzhi-companion:model'),
 action:value=>{if(['open','hide','menu','tips','greetings','tip-cycle-reset'].includes(value)||typeof value==='string'&&(/^tipseen:[a-f0-9]{24}$/.test(value)||/^greet:\d{4}-\d{2}-\d{2}:(morning|noon|afternoon|evening|night)$/.test(value)))ipcRenderer.send('zhouzhi-companion:action',value);},
 drag:value=>{if(['start','move','end'].includes(value))ipcRenderer.send('zhouzhi-companion:drag',value);},
 ignoreMouse:value=>ipcRenderer.send('zhouzhi-companion:mouse',value===true),
 send:value=>ipcRenderer.invoke('zhouzhi-companion:send',{id:value?.id,text:value?.text,mode:value?.mode}),
 onState:callback=>{const handler=(_event,value)=>callback(value);ipcRenderer.on('zhouzhi-companion:state',handler);return()=>ipcRenderer.removeListener('zhouzhi-companion:state',handler);}
}));
