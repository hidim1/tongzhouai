import * as T from './vendor/three.module.js';
import {GLTFLoader} from './vendor/GLTFLoader.js';
import {equipment,parts} from './parts.js';

const byId=id=>document.getElementById(id);
const host=byId('canvasbox'), picker=byId('parts'), question=byId('question'), result=byId('result');
const meshes=[], drafts=new Map(), records=new Map();
let selected='tank', pendingPart=null, section=false, refresh=()=>{};
for (const [key,[title]] of Object.entries(parts)) picker.add(new Option(title,key));
function select(key){
  if(!parts[key])return;
  if(question.dataset.ready)drafts.set(selected,question.value);
  question.dataset.ready='1';
  selected=key;picker.value=key;
  byId('description').textContent=parts[key][1];
  question.value=drafts.has(key)?drafts.get(key):parts[key][2];
  if(key==='element')section=true;
  refresh();showAnswer();
}
function line(tag,text,parent=result){
  const element=document.createElement(tag);element.textContent=text;parent.append(element);return element;
}
function showAnswer(){
  result.replaceChildren();const record=records.get(selected);
  byId('ask').disabled=!!pendingPart;
  if(!record)return;
  if(!record.result){line('p',record.error||record.phase);return;}
  line('h3','舟知答复');line('p',record.result.summary);
  for(const point of record.result.points||[])line('p',point.text+' · '+(point.sourceIds?.join('、')||'通用说明'));
  if(record.result.missingInfo?.length)line('p','需补充：'+record.result.missingInfo.join('、'));
  if(record.sources?.length)line('h3','本次检索资料');
  for(const source of record.sources||[]){
    const d=document.createElement('details');result.append(d);
    line('summary',source.sourceId+' · '+source.title,d);
    if(source.location)line('small',source.location,d);
    line('blockquote',source.quote,d);
  }
}
async function api(url,options={}){
  const response=await fetch(url,{...options,cache:'no-store'});
  if(response.status===401)throw Error('请从本机预览入口打开，以连接舟知知识库。');
  const data=await response.json();
  if(!response.ok)throw Error(data.error||'知识库请求失败。');
  return data;
}
async function follow(key,row){
  while(row.status==='running'){
    const id=row.id;records.set(key,row);showAnswer();
    await new Promise(resolve=>setTimeout(resolve,1800));
    const state=await api('/api/knowledge/questions');
    row=state.questions.find(item=>item.id===id);
    if(!row)throw Error('本次任务暂时无法读取。');
  }
  records.set(key,row);
}
async function restore(){
  try{
    const {questions}=await api('/api/knowledge/questions');
    for(const row of questions){
      const key=Object.keys(parts).find(k=>row.component===equipment+' · '+parts[k][0]);
      if(!key||records.has(key))continue;
      records.set(key,row);
      if(row.status==='running'&&!pendingPart){
        pendingPart=key;
        follow(key,row).catch(e=>records.set(key,{error:e.message})).finally(()=>{pendingPart=null;showAnswer();});
      }
    }
    showAnswer();
  }catch(error){line('p',error.message);}
}
document.querySelector('form').onsubmit=async event=>{
  event.preventDefault();if(pendingPart||!question.value.trim())return;
  const key=selected;pendingPart=key;
  records.set(key,{phase:'正在提交给舟知知识库…'});showAnswer();
  try{
    const {question:task}=await api('/api/knowledge/questions',{method:'POST',headers:{'Content-Type':'application/json','X-Tongzhou-Client':'workspace'},body:JSON.stringify({requestId:crypto.randomUUID(),mode:'question',component:equipment+' · '+parts[key][0],problem:parts[key][0]+'。'+parts[key][1]+'\n用户提问：'+question.value.trim(),publicQuery:''})});
    await follow(key,task);
  }catch(error){records.set(key,{error:error.message});}
  finally{pendingPart=null;showAnswer();}
};
picker.onchange=()=>select(picker.value);select(selected);void restore();

async function init(){
  const renderer=new T.WebGLRenderer({antialias:true,alpha:true});
  renderer.setPixelRatio(Math.min(devicePixelRatio,2));renderer.shadowMap.enabled=true;
  renderer.shadowMap.type=T.VSMShadowMap;renderer.toneMapping=T.ACESFilmicToneMapping;
  renderer.toneMappingExposure=1.16;host.append(renderer.domElement);
  const scene=new T.Scene();renderer.setClearColor(0x000000,0);
  const [panorama,lighting]=await Promise.all([
    new T.TextureLoader().loadAsync('assets/workshop-daylight.jpg'),
    fetch('assets/workshop-light.rgba16').then(response=>{
      if(!response.ok)throw Error('厂房采光贴图读取失败');
      return response.arrayBuffer();
    })
  ]);
  panorama.colorSpace=T.SRGBColorSpace;
  panorama.wrapS=T.RepeatWrapping;
  const lightMap=new T.DataTexture(new Uint16Array(lighting),512,256,T.RGBAFormat,T.HalfFloatType);
  lightMap.mapping=T.EquirectangularReflectionMapping;
  lightMap.minFilter=lightMap.magFilter=T.LinearFilter;lightMap.needsUpdate=true;
  const pm=new T.PMREMGenerator(renderer);
  scene.environment=pm.fromEquirectangular(lightMap).texture;
  scene.environmentRotation.y=Math.PI/2;
  scene.environmentIntensity=.94;lightMap.dispose();pm.dispose();
  // Reproject the baked Blender hall onto its floor and walls so they stay put
  // while the user orbits, changes projection or focuses on a small component.
  const hall=new T.Mesh(new T.BoxGeometry(43.4,6.8,35.2),new T.ShaderMaterial({
    uniforms:{panorama:{value:panorama}},side:T.BackSide,depthWrite:false,
    vertexShader:`varying vec3 hallPoint;
      void main(){vec4 p=modelMatrix*vec4(position,1.);hallPoint=p.xyz;
        gl_Position=projectionMatrix*viewMatrix*p;}`,
    fragmentShader:`uniform sampler2D panorama;varying vec3 hallPoint;
      void main(){vec3 d=normalize(hallPoint-vec3(0.,1.56,0.));
        vec2 uv=vec2(.5+atan(d.x,-d.z)/6.2831853,.5+asin(clamp(d.y,-1.,1.))/3.14159265);
        gl_FragColor=texture2D(panorama,uv);
        #include <colorspace_fragment>
      }`
  }));
  hall.position.y=3.399;hall.renderOrder=-10;scene.add(hall);
  scene.add(new T.HemisphereLight(0xe2eaf4,0xb4aaaa,.33));
  const keylight=new T.DirectionalLight(0xfffaf0,1.38);
  keylight.position.set(-4,7,5);keylight.castShadow=true;
  Object.assign(keylight.shadow.camera,{left:-4,right:4,top:4,bottom:-4});
  keylight.shadow.mapSize.set(2048,2048);keylight.shadow.bias=-.0003;keylight.shadow.normalBias=.006;
  keylight.shadow.radius=4;keylight.shadow.blurSamples=8;scene.add(keylight);
  const rim=new T.DirectionalLight(0xcbdcf3,.86);rim.position.set(5,5,-9);scene.add(rim);
  const ground=new T.Mesh(new T.PlaneGeometry(43.4,35.2),new T.ShadowMaterial({opacity:.11,depthWrite:false}));
  ground.rotation.x=-Math.PI/2;ground.receiveShadow=true;scene.add(ground);
  const shadowCanvas=document.createElement('canvas');
  shadowCanvas.width=256;shadowCanvas.height=128;
  const ctx=shadowCanvas.getContext('2d');
  ctx.scale(2,1);
  const fade=ctx.createRadialGradient(64,64,12,64,64,64);
  fade.addColorStop(0,'rgba(3,12,18,.56)');fade.addColorStop(.6,'rgba(3,12,18,.33)');fade.addColorStop(1,'transparent');
  ctx.fillStyle=fade;ctx.fillRect(0,0,128,128);
  const contact=new T.Mesh(new T.PlaneGeometry(6.4,3.0),new T.MeshBasicMaterial({
    map:new T.CanvasTexture(shadowCanvas),transparent:true,depthWrite:false,toneMapped:false}));
  contact.rotation.x=-Math.PI/2;contact.position.y=.003;scene.add(contact);
  const loader=new GLTFLoader();
  // Decode embedded GLB textures through the same-origin viewer's image policy.
  loader.register(parser=>{
    parser.textureLoader=new T.TextureLoader(parser.options.manager);
    return {name:'NF_embedded_images'};
  });
  const rendered=await loader.loadAsync('assets/tongzhou-nf-assembly.glb');
  scene.add(rendered.scene);
  rendered.scene.traverse(m=>{
    if(!m.isMesh)return;
    let owner=m;
    while(owner && !owner.userData.componentKey)owner=owner.parent;
    m.userData.cover=!!owner?.userData.removableCover;
    m.userData.part=owner?.userData.componentKey;
    m.material=m.material.clone();m.castShadow=!m.material.transparent;m.receiveShadow=true;meshes.push(m);
  });
  // Render a soft reflection separately so the polished floor reflects the
  // selected view and the current cutaway, without becoming selectable itself.
  const reflection=new T.Scene();
  reflection.environment=scene.environment;
  reflection.environmentIntensity=scene.environmentIntensity;
  reflection.environmentRotation.copy(scene.environmentRotation);
  for(const light of scene.children.filter(child=>child.isLight)){
    const copy=light.clone();copy.castShadow=false;reflection.add(copy);
  }
  const reflected=rendered.scene.clone(true);reflected.scale.y*=-1;
  reflection.add(reflected);
  const reflectedCovers=[];
  reflected.traverse(m=>{if(m.isMesh&&m.userData.cover)reflectedCovers.push(m);});
  const mirror=new T.WebGLRenderTarget(384,256);
  const overlay=new T.Mesh(new T.PlaneGeometry(43.4,35.2),new T.ShaderMaterial({
    transparent:true,depthWrite:false,uniforms:{reflectionMap:{value:mirror.texture},texel:{value:new T.Vector2()}},
    vertexShader:`varying vec4 screenPoint;void main(){screenPoint=projectionMatrix*modelViewMatrix*vec4(position,1.);gl_Position=screenPoint;}`,
    fragmentShader:`uniform sampler2D reflectionMap;uniform vec2 texel;varying vec4 screenPoint;
      void main(){vec2 p=screenPoint.xy/screenPoint.w*.5+.5;
        vec4 c=texture2D(reflectionMap,p)*.4;
        c+=.15*(texture2D(reflectionMap,p+texel)+texture2D(reflectionMap,p-texel)
              +texture2D(reflectionMap,p+vec2(texel.x,-texel.y))+texture2D(reflectionMap,p+vec2(-texel.x,texel.y)));
        gl_FragColor=vec4(c.rgb/max(c.a,.001),c.a*.135);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  }));
  overlay.rotation.x=-Math.PI/2;overlay.position.y=.0004;overlay.renderOrder=1;scene.add(overlay);
  const camera=new T.PerspectiveCamera(29,1,.04,100),target=new T.Vector3(0,1.10,0);
  const ortho=new T.OrthographicCamera(-4,4,2,-2,.04,100);
  const initialAz=.47,initialEl=.164;
  let az=initialAz,el=initialEl,zoom=1,view='iso';
  const ray=new T.Raycaster(),pointer=new T.Vector2();
  const pin=byId('pin'),anchor=new T.Vector3(),box=new T.Box3();
  function draw(){
    const w=host.clientWidth,h=host.clientHeight;
    camera.aspect=w/h;
    const r=Math.min(16.8,Math.max(7.55,13.2/camera.aspect)*zoom);
    camera.position.set(target.x+r*Math.sin(az)*Math.cos(el),target.y+r*Math.sin(el),target.z+r*Math.cos(az)*Math.cos(el));
    camera.lookAt(target);camera.updateProjectionMatrix();
    const orthoHeight=Math.max(3.4,(view==='end'?3.05:6.1)/camera.aspect)*zoom;
    Object.assign(ortho,{left:-orthoHeight*camera.aspect/2,right:orthoHeight*camera.aspect/2,top:orthoHeight/2,bottom:-orthoHeight/2});
    ortho.position.copy(target).add(view==='end'?new T.Vector3(-8,0,0):new T.Vector3(0,0,8));
    ortho.lookAt(target);ortho.updateProjectionMatrix();
    const active=view==='iso'?camera:ortho;
    mirror.setSize(Math.max(64,Math.round(w*.42)),Math.max(64,Math.round(h*.42)));
    overlay.material.uniforms.texel.value.set(1.5/mirror.width,1.5/mirror.height);
    renderer.setRenderTarget(mirror);renderer.render(reflection,active);renderer.setRenderTarget(null);
    renderer.render(scene,active);
    const projected=anchor.clone().project(active);pin.hidden=projected.z>1||Math.abs(projected.x)>.92||Math.abs(projected.y)>.9;
    pin.style.left=((projected.x+1)*w/2)+'px';pin.style.top=((-projected.y+1)*h/2)+'px';
  }
  refresh=()=>{
    box.makeEmpty();
    for(const cover of reflectedCovers)cover.visible=!section;
    for(const m of meshes){
      m.visible=!(section&&m.userData.cover);
      m.material.emissive.setHex(m.userData.part===selected?0x547679:0);m.material.emissiveIntensity=.036;
      if(m.userData.part===selected&&m.visible)box.expandByObject(m);
    }
    box.getCenter(anchor);anchor.y=box.max.y+.06;pin.textContent=parts[selected][0];
    byId('cut').setAttribute('aria-pressed',String(section));draw();
  };
  byId('cut').onclick=()=>{section=!section;if(!section&&selected==='element')select('housing');else refresh();};
  function setView(next){
    view=next;zoom=1;target.set(0,1.10,0);
    if(view==='iso'){az=initialAz;el=initialEl;}
    for(const [id,value] of [['front','front'],['end','end'],['reset','iso']])
      byId(id).setAttribute('aria-pressed',String(view===value));
    draw();
  }
  byId('focus').onclick=()=>{
    if(box.isEmpty())return;
    box.getCenter(target);
    const size=box.getSize(new T.Vector3());
    zoom=T.MathUtils.clamp(Math.max(size.y,size.x/camera.aspect,size.z/camera.aspect)*.34,.14,1);
    draw();
  };
  byId('front').onclick=()=>setView('front');
  byId('end').onclick=()=>setView('end');
  byId('reset').onclick=()=>setView('iso');
  const pointers=new Map();let travel=0,pinch=0;
  const distance=()=>{const [a,b]=[...pointers.values()];return Math.hypot(a.x-b.x,a.y-b.y);};
  const boundedZoom=v=>zoom=T.MathUtils.clamp(v,.105,1.8);
  function orbit(dx,dy){if(!dx&&!dy)return;
    if(view!=='iso'){az=view==='end'?-Math.PI/2:0;el=.08;view='iso';byId('front').setAttribute('aria-pressed','false');byId('end').setAttribute('aria-pressed','false');byId('reset').setAttribute('aria-pressed','true');}
    az-=dx*.008;el=T.MathUtils.clamp(el+dy*.006,.08,1.42);draw();}
  host.onpointerdown=e=>{if(e.button!==0)return;host.setPointerCapture(e.pointerId);pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});if(pointers.size===1)travel=0;else if(pointers.size===2){travel=10;pinch=distance();}};
  host.onpointermove=e=>{
    const old=pointers.get(e.pointerId);if(!old)return;const dx=e.clientX-old.x,dy=e.clientY-old.y;
    pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});travel+=Math.abs(dx)+Math.abs(dy);
    if(pointers.size===2){const d=distance();if(d&&pinch)boundedZoom(zoom*pinch/d);pinch=d;draw();}
    else orbit(dx,dy);
  };
  host.onpointercancel=e=>pointers.delete(e.pointerId);
  host.onpointerup=e=>{
    if(!pointers.delete(e.pointerId)||travel>5)return;
    const rect=host.getBoundingClientRect();pointer.set(2*(e.clientX-rect.left)/rect.width-1,1-2*(e.clientY-rect.top)/rect.height);
    ray.setFromCamera(pointer,view==='iso'?camera:ortho);
    const hit=ray.intersectObjects(meshes.filter(m=>m.visible),false)[0];
    if(hit)select(hit.object.userData.part);
  };
  host.addEventListener('wheel',e=>{e.preventDefault();boundedZoom(zoom*Math.exp(.001*e.deltaY));draw();},{passive:false});
  host.onkeydown=e=>{const dirs={ArrowLeft:[-12,0],ArrowRight:[12,0],ArrowUp:[0,10],ArrowDown:[0,-10]};if(dirs[e.key]){e.preventDefault();orbit(...dirs[e.key]);}};
  new ResizeObserver(()=>{renderer.setSize(host.clientWidth,host.clientHeight,false);draw();}).observe(host);
  refresh();
}
init().catch(()=>{byId('warning').textContent='三维视图暂未加载。仍可从部件列表选择并向知识库提问。';});
