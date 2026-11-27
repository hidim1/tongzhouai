export const computerActions=['observe','click','type','key','scroll'];
export const computerKeys=['ENTER','TAB','ESC','BACKSPACE','DELETE','HOME','END','PAGEUP','PAGEDOWN','LEFT','RIGHT','UP','DOWN','SPACE','CTRL+A','CTRL+C','CTRL+V','CTRL+S','CTRL+Z','CTRL+Y','CTRL+F','ALT+TAB','ALT+F4','WIN'];
export const computerSchema={type:'object',additionalProperties:false,properties:{action:{type:'string',enum:computerActions},observationId:{type:'string'},x:{type:'integer',minimum:0,maximum:16384},y:{type:'integer',minimum:0,maximum:16384},button:{type:'string',enum:['left','right','double']},text:{type:'string',maxLength:2000},key:{type:'string',enum:['',...computerKeys]},delta:{type:'integer',minimum:-5,maximum:5},purpose:{type:'string',minLength:1,maxLength:200}},required:['action','observationId','x','y','button','text','key','delta','purpose']};
export function validateComputerAction(a){
 if(!a||typeof a!=='object'||Array.isArray(a)||Object.keys(a).some(k=>!Object.hasOwn(computerSchema.properties,k))||!computerActions.includes(a.action)||typeof a.purpose!=='string'||!a.purpose.trim()||a.purpose.length>200)throw Error('电脑操作参数无效');
 for(const k of ['observationId','text','key','button'])if(typeof a[k]!=='string')throw Error('电脑操作参数无效');
 if(!Number.isSafeInteger(a.x)||!Number.isSafeInteger(a.y)||a.x<0||a.y<0||a.x>16384||a.y>16384||!Number.isSafeInteger(a.delta)||Math.abs(a.delta)>5||a.text.length>2000||!['left','right','double'].includes(a.button)||a.key&&!computerKeys.includes(a.key))throw Error('电脑操作参数无效');
 if(a.action==='observe'&&a.observationId!==''||a.action!=='observe'&&!/^obs-[a-f0-9-]{36}$/.test(a.observationId))throw Error('请先取得本任务当前屏幕，不使用旧坐标');
 if(a.action==='type'&&(!a.text||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(a.text))||a.action==='key'&&!computerKeys.includes(a.key)||a.action==='scroll'&&!a.delta)throw Error('电脑输入参数无效');
 return {...a};
}
export function computerIntent(message=''){return /电脑|桌面|屏幕|鼠标|点击|窗口|快捷键|键盘|打开.{0,20}(?:软件|程序|浏览器|记事本)|操作.{0,15}(?:Windows|windows|电脑)/.test(message);}
