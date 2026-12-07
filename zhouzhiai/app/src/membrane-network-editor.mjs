export function networkEditor(host,net,nodes,changed){
 const el=(tag,text,parent)=>{const x=document.createElement(tag);if(text)x.textContent=text;parent.append(x);return x};
 const box=el('dialog','',host);box.className='mn-settings';box.setAttribute('aria-label','流程设置');
 const close=el('button','完成',box);close.type='button';close.className='m-back';close.onclick=()=>box.close();
 const body=el('div','',box);
 function render(){
  body.replaceChildren();
  const row=()=>{const r=el('div','',body);r.className='mn-row';return r};
  const btn=(p,t,fn)=>{const b=el('button',t,p);b.type='button';b.className='m-back';b.onclick=()=>{fn();changed();render()}};
  const field=(r,t,v,save,options,hint='')=>{
   const l=el('label',t,r),x=el(options?'select':'input','',l);
   if(options)for(const [id,s] of options)x.add(new Option(s,id));
   x.value=v||'';x.placeholder=hint;x.oninput=()=>{save(x.value);changed()};return x;
  };
  const names=nodes.map((n,i)=>[n.id,'M'+String(i+1).padStart(2,'0')+' '+(n.type||net.groups.find(g=>g.id===n.id)?.custom||'未选择')]);
  el('p','路线名称相同的模块归为一条路线。填写不同名称即可分线。上方顺序用于排列，实际接管按下方物流连接绘制。台数在工艺设计参数中填写。库外设备可保留下拉框为空，在此填写名称和台数，按整机列项。',body);
  for(const [id,label] of names){
   const r=row();el('strong',label,r);
   const g=()=>net.groups.find(x=>x.id===id);
   const custom=nodes.find(n=>n.id===id)?.type?[]:[['custom','项目专用设备','库外设备按整机列项'],['count','设备台数','台']];
   for(const [k,t,h] of [...custom,['route','所属路线','路线一'],['running','运行台数','待确认'],['model','整机型号','按项目填写']]){
    const input=field(r,t,g()?.[k],v=>{if(!g())net.groups.push({id});g()[k]=v},null,h);input.maxLength=({route:40,custom:60,count:6,running:6})[k]||100;input.onchange=()=>{if(k==='custom')render()};
   }
  }
  el('h4','物流连接',body);el('small','每行连接两个模块。分流、合流和回流可分别添加。未填流量不自动分摊。',body);
  for(const e of net.links){const r=row();for(const [k,t] of [['from','起点'],['to','终点'],['stream','介质或支路'],['flow','流量 m³/h']])field(r,t,e[k],v=>e[k]=v,['from','to'].includes(k)?[['','请选择'],...names]:null);btn(r,'移除',()=>net.links.splice(net.links.indexOf(e),1))}
  btn(body,'＋ 添加连接',()=>net.links.push({}));
  el('h4','共用系统与补充物料',body);el('small','数量按所选模块合计。填写“替代物料”后，仅移除所选模块中名称完全一致的单机物料。留空则单独增加。',body);
  for(const a of net.assets){
   const r=row();for(const [k,t] of [['name','名称'],['replace','替代物料'],['qty','合计数量'],['unit','单位'],['spec','规格型号'],['material','材质'],['brand','品牌']])field(r,t,a[k],v=>a[k]=v,null,k==='replace'?'如 控制系统':'');
   btn(r,'移除',()=>net.assets.splice(net.assets.indexOf(a),1));
   const scope=row();el('span','所属模块',scope);
   for(const [id,label] of names){const l=el('label','',scope),x=el('input','',l);x.type='checkbox';x.checked=a.members.includes(id);l.append(label);x.onchange=()=>{a.members=x.checked?[...a.members,id]:a.members.filter(v=>v!==id);changed()}}
   if(a.members.some(id=>!nodes.some(n=>n.id===id)))btn(scope,'清除已移除的模块关联',()=>a.members=a.members.filter(id=>nodes.some(n=>n.id===id)));
  }
  btn(body,'＋ 添加共用系统或物料',()=>net.assets.push({members:[],unit:'套'}));
 }
 return ()=>{render();box.showModal()};
}
