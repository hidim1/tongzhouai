import * as T from './vendor/three.module.js';
import {GLTFLoader} from './vendor/GLTFLoader.js';
import {RoomEnvironment} from './vendor/RoomEnvironment.js';
import {createIdleMotion,facingAngles} from './motion.mjs';

// Display the supplied v18 mesh and packed materials, without rebuilding its shape.
const canvas=document.getElementById('character-canvas'),host=document.getElementById('character');
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
let renderer,scene,camera,body,visual,environment,pmrem,raf,last=0,previous=0,lost=false,disposed=false;
let state='idle',rest=false,manual=false,manualUntil=0,hovered=false,interacting=false,action=null,transition=null,followX=0,followY=0;
const idleMotion=createIdleMotion();
const axisY=new T.Vector3(0,1,0),axisX=new T.Vector3(1,0,0);
const base=new T.Quaternion().setFromAxisAngle(axisY,Math.PI/4),target=base.clone();
const yaw=new T.Quaternion(),pitch=new T.Quaternion();
function dispose(){
 if(disposed)return;disposed=true;cancelAnimationFrame(raf);
 const geometries=new Set(),materials=new Set(),textures=new Set();
 scene?.traverse(o=>{if(o.geometry)geometries.add(o.geometry);for(const m of Array.isArray(o.material)?o.material:o.material?[o.material]:[]){materials.add(m);for(const v of Object.values(m))if(v?.isTexture)textures.add(v);}});
 geometries.forEach(g=>g.dispose());materials.forEach(m=>m.dispose());textures.forEach(t=>t.dispose());
 environment?.dispose();pmrem?.dispose();renderer?.dispose();
}
function frame(now){
 if(disposed)return;raf=requestAnimationFrame(frame);
 if(document.hidden||lost||now-last<1000/(action||window.zhouzhi3D?.dragging?30:20))return;
 const dt=Math.min(.05,(now-(previous||now))/1000);previous=now;last=now;
 const t=now/1000,age=action?(now-action.at)/1000:0;
 if(manual&&!window.zhouzhi3D?.dragging&&now> manualUntil&&!action)manual=false;
 const ambient=idleMotion(now,{paused:rest||state!=='idle'||hovered||interacting||manual||!!action||!!transition||window.zhouzhi3D?.dragging,reduced:reduced.matches});
 if(action?.kind==='turn'){
  const p=Math.min(1,age/3.4),a=reduced.matches?1:.5-.5*Math.cos(Math.PI*p);
  target.copy(action.start).multiply(yaw.setFromAxisAngle(axisY,a*Math.PI*2));
  if(p===1||reduced.matches){manual=action.manual;action=null;}
 }else if(!manual&&!transition){
  let y=hovered&&!rest?followX*.95:Math.PI/4+ambient.yaw,p=hovered&&!rest?followY*.23:ambient.pitch;
  if(!reduced.matches&&!rest&&state==='thinking')y+=Math.sin(t*1.2)*.07;
  if(action&&!reduced.matches){const pulse=Math.sin(Math.min(1,age/1.8)*Math.PI);if(['look','peek'].includes(action.kind))y+=pulse*.5;if(action.kind==='bow')p+=pulse*.22;}
  target.copy(yaw.setFromAxisAngle(axisY,y)).multiply(pitch.setFromAxisAngle(axisX,p));
 }
 if(transition){
  const p=Math.min(1,(now-transition.at)/(reduced.matches?1:700)),smooth=p*p*(3-2*p);
  body.quaternion.slerpQuaternions(transition.from,transition.to,smooth);
  if(p===1){target.copy(transition.to);transition=null;}
 }else body.quaternion.slerp(target,reduced.matches?1:1-Math.exp(-dt*12));
 const desiredBob=reduced.matches?0:hovered&&!rest?-followY*.035:ambient.bob;
 body.position.y+=(desiredBob-body.position.y)*(reduced.matches?1:1-Math.exp(-dt*8));
 visual.rotation.z=ambient.roll;
 if(!reduced.matches&&!rest&&(state==='complete'||['wave','pat'].includes(action?.kind))){const phase=action?age*7:t*5;body.position.y+=Math.abs(Math.sin(phase))*.035;visual.rotation.z=Math.sin(phase)*.035;}
 if(action&&action.kind!=='turn'&&age>2.1)action=null;
 try{renderer.render(scene,camera);host.dataset.threeReady='true';}catch{lost=true;host.dataset.threeReady='false';}
}
window.addEventListener('pagehide',dispose,{once:true});
try{
 renderer=new T.WebGLRenderer({canvas,alpha:true,antialias:true,powerPreference:'low-power'});
 renderer.setPixelRatio(Math.min(devicePixelRatio||1,1.5));renderer.setSize(174,162,false);renderer.setClearColor(0,0);
 renderer.outputColorSpace=T.SRGBColorSpace;renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=1;
 scene=new T.Scene();const half=1.2,aspect=174/162;
 camera=new T.OrthographicCamera(-half*aspect,half*aspect,half,-half,.1,30);
 camera.position.set(0,2,6);camera.lookAt(0,0,0);
 pmrem=new T.PMREMGenerator(renderer);const room=new RoomEnvironment();environment=pmrem.fromScene(room,.04);room.dispose();
 scene.environment=environment.texture;scene.environmentIntensity=.75;
 scene.add(new T.HemisphereLight(0xf3faff,0x4f6a8c,.5));
 const key=new T.DirectionalLight(0xffffff,1.3);key.position.set(-3,5,4);scene.add(key);
 const fill=new T.DirectionalLight(0xe7f8ff,.6);fill.position.set(4,1,-3);scene.add(fill);
 const bytes=await window.zhouzhiPet.loadModel();
 if(disposed)throw Error('closed');
 const buffer=bytes instanceof ArrayBuffer?bytes:new Uint8Array(bytes).buffer;
 let missingTexture=false;const manager=new T.LoadingManager();manager.onError=()=>{missingTexture=true;};
 const gltf=await new GLTFLoader(manager).parseAsync(buffer,'');
 if(missingTexture)throw Error('texture');
 if(disposed)throw Error('closed');
 const model=gltf.scene,box=new T.Box3().setFromObject(model),center=box.getCenter(new T.Vector3()),size=box.getSize(new T.Vector3());
 if(!Number.isFinite(size.length())||size.length()<=0)throw Error('empty');
 model.position.sub(center);const normalizer=new T.Group();normalizer.scale.setScalar(2.1/Math.max(size.x,size.y,size.z));normalizer.add(model);visual=normalizer;
 body=new T.Group();body.add(normalizer);body.quaternion.copy(base);scene.add(body);
 host.dataset.modelVersion='v18';
 window.zhouzhi3D={dragging:false,
  rotate(dx,dy){if(!Number.isFinite(dx)||!Number.isFinite(dy))return;manual=true;manualUntil=performance.now()+3000;transition=null;action=null;target.copy(body.quaternion).premultiply(yaw.setFromAxisAngle(axisY,Math.max(-120,Math.min(120,dx))*.012)).premultiply(pitch.setFromAxisAngle(axisX,Math.max(-120,Math.min(120,dy))*.012)).normalize();},
  hover(value){hovered=value===true;if(hovered){transition=null;action=null;manual=false;}else{followX=0;followY=0;}},
  engage(value){interacting=value===true;},
  follow(x,y){followX=Math.max(-1,Math.min(1,x));followY=Math.max(-1,Math.min(1,y));},
  setState(s,r){if(s!==state&&s!=='idle'){action=null;transition=null;}state=s;rest=r===true;},
  facing(v){if(!['auto','front','left','right','back'].includes(v))return;manual=v!=='auto';manualUntil=performance.now()+3000;action=null;const to=v==='auto'?base.clone():new T.Quaternion().setFromAxisAngle(axisY,facingAngles[v]);transition={from:body.quaternion.clone(),to,at:performance.now()};},
  gesture(kind){if(!['turn','look','bow','peek','pat','wave'].includes(kind))return;transition=null;target.copy(body.quaternion);action={kind,at:performance.now(),start:target.clone(),manual};if(kind==='turn')manual=true;},dispose
 };
 canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();lost=true;host.dataset.threeReady='false';});
 canvas.addEventListener('webglcontextrestored',()=>{lost=false;previous=0;});
 document.addEventListener('visibilitychange',()=>{if(document.hidden)idleMotion(performance.now(),{paused:true});});
 window.dispatchEvent(new Event('zhouzhi3d-ready'));raf=requestAnimationFrame(frame);
}catch{host.dataset.threeReady='false';dispose();}
