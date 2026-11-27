import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {EventEmitter} from 'node:events';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{createCompanion,workspaceSender,clampPosition}=require('../member-client/companion.cjs');
function fixture(t){const dir=fs.mkdtempSync(path.join(os.tmpdir(),'zhouzhi-pet-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));fs.writeFileSync(path.join(dir,'installation.enc'),'retained activation');
 const windows=[];class Window extends EventEmitter{constructor(options){super();this.options=options;this.position=[options.x||0,options.y||0];this.visible=false;this.webContents=new EventEmitter();Object.assign(this.webContents,{mainFrame:{url:''},sent:[],send:(channel,value)=>this.webContents.sent.push({channel,value}),isDestroyed:()=>false,setWindowOpenHandler:fn=>this.openHandler=fn,session:{setPermissionRequestHandler:fn=>this.permissions=fn,webRequest:{onBeforeRequest:fn=>this.requests=fn}}});windows.push(this);}isDestroyed(){return false;}getPosition(){return this.position;}setPosition(x,y){this.position=[x,y];}showInactive(){this.visible=true;}show(){this.visible=true;}hide(){this.visible=false;}restore(){}focus(){this.focused=true;}setIgnoreMouseEvents(v){this.ignore=v;}async loadFile(p){this.webContents.mainFrame.url=new URL('file://'+p).href;}destroy(){this.destroyed=true;}}
 class Tray extends EventEmitter{setToolTip(){}setContextMenu(value){this.menu=value;}destroy(){this.destroyed=true;}}
 const ipc=new EventEmitter();ipc.handle=(n,f)=>(ipc.handles??={})[n]=f;ipc.removeHandler=n=>delete ipc.handles[n];const menu={buildFromTemplate:items=>(menu.latest={items,popup(){}})};
 const main=new Window({});main.webContents.mainFrame.url='http://example.test/';main.webContents.getURL=()=>main.webContents.mainFrame.url;
 const app={getPath:()=>dir,quit(){app.quitCalled=true;}},screen={getPrimaryDisplay:()=>({workArea:{x:0,y:0,width:1440,height:900}}),getAllDisplays:()=>[{workArea:{x:0,y:0,width:1440,height:900}}],getCursorScreenPoint:()=>({x:500,y:600})};
 const controller=createCompanion({app,BrowserWindow:Window,Tray,Menu:menu,ipcMain:ipc,screen,mainWindow:main,origin:()=> 'http://example.test',root:dir});t.after(()=>controller.destroy());const pet=windows[1];
 const evt=w=>({sender:w.webContents,senderFrame:w.webContents.mainFrame});return{dir,controller,pet,main,ipc,app,evt,screen,menu};
}
test('desktop bridge enforces sender/frame/origin and the local mascot cannot navigate to outside pages',t=>{
 const f=fixture(t),event=f.evt(f.main);assert.equal(workspaceSender(event,f.main,'http://example.test'),true);assert.equal(workspaceSender({...event,senderFrame:{url:'http://evil.test/'}},f.main,'http://example.test'),false);
 assert.deepEqual(f.pet.openHandler({url:'https://evil.test'}),{action:'deny'});let answer;f.pet.requests({url:'https://evil.test'},r=>answer=r);assert.equal(answer.cancel,true);
 assert.equal(f.pet.options.webPreferences.sandbox,true);assert.equal(f.pet.options.webPreferences.nodeIntegration,false);assert.equal(f.pet.options.transparent,true);
 const wrong=f.evt(f.main);f.ipc.emit('zhouzhi-companion:action',wrong,'open');assert.equal(f.main.focused,undefined);f.ipc.emit('zhouzhi-companion:action',f.evt(f.pet),'open');assert.equal(f.main.focused,true);
});
test('status changes and completion timer survive repeated polling; old completed tasks do not cause notifications',t=>{
 t.mock.timers.enable({apis:['setTimeout']});const f=fixture(t),emit=v=>f.ipc.emit('zhouzhi-companion:status',f.evt(f.main),v),last=()=>f.pet.webContents.sent.at(-1).value;
 emit({busy:false,mode:'chat',completed:['old']});assert.equal(last().state,'idle');emit({busy:true,mode:'work',completed:['old']});assert.equal(last().state,'thinking');
 emit({busy:false,mode:'work',completed:['old','new']});assert.equal(last().state,'complete');t.mock.timers.tick(2000);emit({busy:false,mode:'work',completed:['old','new']});t.mock.timers.tick(3100);assert.equal(last().state,'idle');
 f.main.webContents.mainFrame.url='http://example.test/member/login';f.main.webContents.emit('did-navigate');assert.equal(last().reset,true);
});
test('quick messages await trusted workspace acknowledgement, and require login without touching activation files',async t=>{
 const f=fixture(t),value={id:'desk-test-request-1234',text:'你好',mode:'chat'},send=f.ipc.handles['zhouzhi-companion:send'];
 assert.equal((await send(f.evt(f.main),value)).ok,false);
 const pending=send(f.evt(f.pet),value);assert.equal(f.main.webContents.sent.at(-1).channel,'zhouzhi-companion:compose');assert.equal((await send(f.evt(f.pet),value)).ok,false);
 f.ipc.emit('zhouzhi-companion:ack',f.evt(f.main),{id:value.id,ok:true});assert.equal((await pending).ok,true);
 f.main.webContents.mainFrame.url='http://example.test/member/login';assert.equal((await send(f.evt(f.pet),{...value,id:'desk-test-request-2345'})).ok,false);assert.equal(f.main.focused,true);
 f.controller.hide();assert.equal(JSON.parse(fs.readFileSync(path.join(f.dir,'companion.json'))).visible,false);assert.equal(fs.readFileSync(path.join(f.dir,'installation.enc'),'utf8'),'retained activation');
});
test('desktop position is clamped to visible work areas including negative-coordinate monitors',()=>{
 const displays=[{workArea:{x:0,y:0,width:1440,height:900}},{workArea:{x:-1920,y:0,width:1920,height:1080}}];assert.deepEqual(clampPosition({x:1400,y:850},displays),{x:1080,y:420});assert.deepEqual(clampPosition({x:-1800,y:300},displays),{x:-1800,y:300});assert.deepEqual(clampPosition({x:99999,y:99999},displays),{x:1080,y:420});
});

test('bundled 3D model bridge accepts only the local mascot and preserves activation',async t=>{
 const f=fixture(t),read=f.ipc.handles['zhouzhi-companion:model'];
 const folder=path.join(f.dir,'companion/assets');fs.mkdirSync(folder,{recursive:true});
 const model=Buffer.alloc(20);model.write('glTF');model.writeUInt32LE(2,4);model.writeUInt32LE(20,8);model.writeUInt32LE(0,12);model.write('JSON',16);
 fs.writeFileSync(path.join(folder,'zhouzhi-v18.glb'),model);
 await assert.rejects(read(f.evt(f.main)),/请求无效/);
 await assert.rejects(read({...f.evt(f.pet),senderFrame:{url:f.pet.webContents.mainFrame.url}}),/请求无效/);
 const bytes=await read(f.evt(f.pet),'../../installation.enc');assert.deepEqual(Buffer.from(bytes),model);
 assert.equal(fs.readFileSync(path.join(f.dir,'installation.enc'),'utf8'),'retained activation');
 // Cached local bytes do not turn the API into a general-purpose file reader.
 fs.writeFileSync(path.join(folder,'zhouzhi-v18.glb'),'changed');assert.deepEqual(Buffer.from(await read(f.evt(f.pet))),model);
 f.controller.destroy();assert.equal(f.ipc.handles['zhouzhi-companion:model'],undefined);
});

test('invalid local model fails safely; blob access is restricted to embedded images',async t=>{
 const f=fixture(t);fs.mkdirSync(path.join(f.dir,'companion/assets'),{recursive:true});
 fs.writeFileSync(path.join(f.dir,'companion/assets/zhouzhi-v18.glb'),Buffer.alloc(20));
 await assert.rejects(f.ipc.handles['zhouzhi-companion:model'](f.evt(f.pet)),/形象文件无效/);
 const check=(url,resourceType)=>{let result;f.pet.requests({url,resourceType},v=>result=v);return result.cancel;};
 assert.equal(check('https://outside.test/model.glb','fetch'),true);
 assert.equal(check('blob:null/local-texture','image'),false);
 assert.equal(check('blob:null/bitmap-texture','xhr'),false);
 assert.equal(check('blob:null/code','script'),true);
 assert.equal(check('file:///private/account.json','fetch'),true);
});

test('show brings a saved mascot back into the current display work area',t=>{
 const f=fixture(t);f.pet.setPosition(-900,900);f.controller.show();assert.deepEqual(f.pet.getPosition(),[0,420]);
});

test('quiet and proactive bubble preferences move to the tray and retain encrypted activation',t=>{
 const f=fixture(t),choose=label=>f.menu.latest.items.find(i=>i.label===label);
 assert.equal(choose('主动说话').checked,true);assert.equal(choose('安静陪伴').checked,false);
 choose('主动说话').click();choose('安静陪伴').click();
 const state=f.pet.webContents.sent.at(-1).value;
 assert.equal(state.proactiveBubbles,false);assert.equal(state.resting,true);
 const saved=JSON.parse(fs.readFileSync(path.join(f.dir,'companion.json')));
 assert.equal(saved.proactiveBubbles,false);assert.equal(saved.resting,true);
 assert.equal(fs.readFileSync(path.join(f.dir,'installation.enc'),'utf8'),'retained activation');
});

test('catalog is not resent with status polling and tip preferences do not change activation',t=>{
 const f=fixture(t),tip={id:'a'.repeat(24),text:'电渗析隔板存放时，不同型号、厚度要分开放，做好标识。',title:'电渗析隔板保存注意事项',label:'正文'},emit=v=>f.ipc.emit('zhouzhi-companion:status',f.evt(f.main),v);
 emit({busy:false,mode:'chat',completed:[],tips:[tip]});assert.equal(f.pet.webContents.sent.at(-1).value.tips.length,1);
 emit({busy:false,mode:'chat',completed:[]});assert.equal(f.pet.webContents.sent.at(-1).value.tips,undefined);
 f.ipc.emit('zhouzhi-companion:action',f.evt(f.pet),'tipseen:'+tip.id);f.ipc.emit('zhouzhi-companion:action',f.evt(f.pet),'tipseen:'+'b'.repeat(24));
 f.ipc.emit('zhouzhi-companion:action',f.evt(f.pet),'greetings');const saved=JSON.parse(fs.readFileSync(path.join(f.dir,'companion.json')));assert.deepEqual(saved.seenTipIds,[tip.id]);assert.equal(saved.greetings,false);assert.equal(fs.readFileSync(path.join(f.dir,'installation.enc'),'utf8'),'retained activation');
});

test('knowledge bubbles accept only bounded plain source excerpts and never auto-send a question',()=>{const {cleanKnowledgeTips}=require('../member-client/companion.cjs');const tip={id:'a'.repeat(24),text:'安装前按照制造商要求核对设备转向和管路。',title:'离心泵手册',label:'第1页'};assert.deepEqual(cleanKnowledgeTips([tip]),[tip]);assert.deepEqual(cleanKnowledgeTips([{...tip,text:'x'.repeat(111)}]),[]);assert.deepEqual(cleanKnowledgeTips(Array(5001).fill(tip)),[]);const renderer=fs.readFileSync(new URL('../member-client/companion/renderer.js',import.meta.url),'utf8');assert.ok(renderer.includes('lastActivity<120000'));assert.ok(renderer.includes('lastKnowledge<600000'));assert.ok(!renderer.includes("input.value='请解释《'"));assert.ok(!renderer.includes("innerHTML"));});

test('knowledge bubble overrides the passive animation bubble pointer policy',()=>{const css=fs.readFileSync(new URL('../member-client/companion/styles.css',import.meta.url),'utf8');assert.match(css,/\.bubble\.knowledge\{pointer-events:auto/);});

test('knowledge tips still appear after autonomous idle actions and never submit automatically',async()=>{
 const {runInNewContext}=await import('node:vm');let time=1000000,sequence=0,listener,sends=0;const timers=new Map(),nodes=new Map();
 function node(id){if(!nodes.has(id))nodes.set(id,{id,hidden:['panel','interactions','bubble'].includes(id),value:'',children:[],ownText:'',get textContent(){return this.ownText+this.children.map(c=>c.textContent).join('');},set textContent(v){this.ownText=v;this.children=[];},append(...items){this.children.push(...items);},dataset:{},classList:{add(){},remove(){},toggle(){}},setAttribute(){},addEventListener(){},focus(){},getBoundingClientRect:()=>({left:0,top:0,right:174,bottom:184,width:174}),click(){this.onclick?.();}});return nodes.get(id);}
 const set=(fn,ms,repeat=false)=>{const id=++sequence;timers.set(id,{fn,at:time+ms,ms,repeat});return id;},tick=ms=>{const end=time+ms;for(;;){const row=[...timers].sort((a,b)=>a[1].at-b[1].at)[0];if(!row||row[1].at>end)break;time=row[1].at;timers.delete(row[0]);if(row[1].repeat)timers.set(row[0],{...row[1],at:time+row[1].ms});row[1].fn();}time=end;};
 const bridge={ignoreMouse(){},drag(){},action(){},send:async()=>{sends++;return{ok:true};},onState:fn=>listener=value=>fn({...value,proactiveBubbles:false})};
 const source=fs.readFileSync(new URL('../member-client/companion/renderer.js',import.meta.url),'utf8');runInNewContext(source,{window:{zhouzhiPet:bridge,matchMedia:()=>({matches:false}),addEventListener(){}},document:{hidden:false,createElement:tag=>node('dynamic-'+(++sequence)),getElementById:node,querySelectorAll:()=>[],addEventListener(){}},Date:{now:()=>time},Math:Object.assign(Object.create(Math),{random:()=>.5}),setTimeout:(fn,ms)=>set(fn,ms),setInterval:(fn,ms)=>set(fn,ms,true),clearTimeout:id=>timers.delete(id),clearInterval:id=>timers.delete(id),crypto:{randomUUID:()=> 'fixture-id'}});
 const tip={id:'a'.repeat(24),text:'不同型号、厚度隔板分开存放，做好标识。',title:'隔板保存说明',label:'正文'};listener({state:'idle',mode:'chat',tipsEnabled:true,tips:[tip]});tick(119999);assert.equal(node('bubble').hidden,true);listener({state:'thinking',mode:'chat',tipsEnabled:true,tips:[tip]});tick(1);assert.equal(node('bubble').hidden,true);listener({state:'idle',mode:'chat',engaged:true,tipsEnabled:true,tips:[tip]});tick(15000);assert.equal(node('bubble').hidden,true);listener({state:'idle',mode:'chat',tipsEnabled:false,tips:[tip]});tick(15000);assert.equal(node('bubble').hidden,true);listener({state:'idle',mode:'chat',tipsEnabled:true,tips:[tip]});node('message').value='unfinished draft';tick(15000);assert.equal(node('bubble').hidden,true);assert.equal(node('message').value,'unfinished draft');node('message').value='';tick(15000);assert.equal(node('bubble').hidden,false);assert.ok(node('bubble').textContent.includes(tip.text));assert.equal(sends,0);const buttons=node('bubble').children.at(-1).children;buttons[0].click();assert.equal(node('message').value,'');assert.equal(sends,0);assert.equal(node('panel').hidden,true);assert.equal(node('bubble').hidden,false);assert.ok(node('bubble').textContent.includes(tip.text));assert.equal(node('bubble').children[2].hidden,true);node('bubble').children.at(-1).children[2].click();assert.equal(node('bubble').children[2].hidden,false);
});
