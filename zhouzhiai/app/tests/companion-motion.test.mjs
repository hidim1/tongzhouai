import test from 'node:test';import assert from 'node:assert/strict';
import fs from 'node:fs';import {runInNewContext} from 'node:vm';
import {createIdleMotion,facingAngles} from '../member-client/companion/motion.mjs';

test('idle model sways and turns without pointer or command input',()=>{
 const sample=createIdleMotion(()=>.5),frames=[];
 for(let t=0;t<=6000;t+=100)frames.push(sample(t));
 const span=key=>Math.max(...frames.map(f=>f[key]))-Math.min(...frames.map(f=>f[key]));
 assert(span('yaw')>.25);assert(span('roll')>.04);assert(span('bob')>.08);assert(span('pitch')>.08);
 assert.equal(sample(8500).turning,true);
 assert(sample(11100).yaw>2.8,'Autonomous turn reaches the back without a command');
 assert.equal(sample(13700).turning,false);
});
test('hover, work and rest stop autonomous turns, with a grace period before resuming',()=>{
 const sample=createIdleMotion(()=>.5);sample(0);sample(8500);
 assert.deepEqual(sample(9000,{paused:true}),{yaw:0,pitch:0,roll:0,bob:0,turning:false});
 sample(120000,{paused:true});assert.equal(sample(120001).turning,false);
 assert.equal(sample(128500).turning,false);assert.equal(sample(128501).turning,true);
 assert.deepEqual(sample(140000,{reduced:true}),{yaw:0,pitch:0,roll:0,bob:0,turning:false});
});
test('left and right correspond to the boat nose moving toward the same screen direction',()=>{
 assert(Math.sin(facingAngles.left)<0);assert(Math.sin(facingAngles.right)>0);
});

function rendererFixture(){
 let time=1000000,seq=0,listener,sends=0;const timers=new Map(),nodes=new Map();
 const node=id=>{
  if(!nodes.has(id))nodes.set(id,{hidden:['panel','bubble'].includes(id),value:'',children:[],ownText:'',
   get textContent(){return this.ownText+this.children.map(c=>c.textContent).join('');},
   set textContent(v){this.ownText=v;this.children=[];},append(...v){this.children.push(...v);},
   dataset:{},classList:{add(){},remove(){},toggle(){}},setAttribute(){},handlers:{},
   addEventListener(type,fn){this.handlers[type]=fn;},focus(){},getBoundingClientRect:()=>({left:0,top:0,bottom:162,width:174,height:162})});
  return nodes.get(id);
 };
 const set=(fn,ms,repeat=false)=>{const id=++seq;timers.set(id,{fn,at:time+ms,ms,repeat});return id;};
 const tick=ms=>{const end=time+ms;for(;;){const row=[...timers].sort((a,b)=>a[1].at-b[1].at)[0];if(!row||row[1].at>end)break;time=row[1].at;timers.delete(row[0]);if(row[1].repeat)timers.set(row[0],{...row[1],at:time+row[1].ms});row[1].fn();}time=end;};
 const bridge={ignoreMouse(){},drag(){},action(){},send:async()=>{sends++;return{ok:true};},onState:fn=>listener=fn};
 runInNewContext(fs.readFileSync(new URL('../member-client/companion/renderer.js',import.meta.url),'utf8'),{
  window:{zhouzhiPet:bridge,matchMedia:()=>({matches:false}),addEventListener(){}},
  document:{hidden:false,getElementById:node,querySelectorAll:()=>[],addEventListener(){},createElement:()=>node('generated-'+(++seq))},
  Date:{now:()=>time},Math:Object.assign(Object.create(Math),{random:()=>.5}),
  setTimeout:(fn,ms)=>set(fn,ms),setInterval:(fn,ms)=>set(fn,ms,true),clearTimeout:id=>timers.delete(id),clearInterval:id=>timers.delete(id),crypto:{randomUUID:()=> 'fixture-request'}});
 const state=value=>listener({state:'idle',mode:'chat',tipsEnabled:false,greetingsEnabled:false,proactiveBubbles:true,...value});
 return{node,tick,state,get sends(){return sends;}};
}
test('proactive bubbles appear autonomously, rotate their wording, and never send messages',()=>{
 const f=rendererFixture();f.state({});f.tick(19000);
 assert.equal(f.node('bubble').hidden,false);const first=f.node('bubble').textContent;assert(first.length>0);
 f.tick(4501);assert.equal(f.node('bubble').hidden,true);f.tick(60499);
 assert.equal(f.node('bubble').hidden,false);assert.notEqual(f.node('bubble').textContent,first);assert.equal(f.sends,0);
});
test('typing, active work, quiet preference and opt-out suppress autonomous bubbles',()=>{
 for(const state of [{state:'thinking'},{engaged:true},{resting:true},{proactiveBubbles:false}]){
  const f=rendererFixture();f.state(state);f.tick(20000);assert.equal(f.node('bubble').hidden,true);assert.equal(f.sends,0);
 }
 const f=rendererFixture();f.state({});f.node('message').value='unfinished draft';f.tick(20000);
 assert.equal(f.node('bubble').hidden,true);assert.equal(f.node('message').value,'unfinished draft');
 f.node('message').value='';f.tick(64000);assert.equal(f.node('bubble').hidden,false);
 f.node('message').value='typing';f.node('message').handlers.input();assert.equal(f.node('bubble').hidden,true);
 assert.equal(f.sends,0);
});
