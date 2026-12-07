import {pressureResults} from '../shared/membrane-step-one.mjs';
import {matchedSchedule} from './membrane-design-intake.mjs';

const number=v=>String(v??'').trim()!==''&&Number.isFinite(+v)?+v:null;
const fmt=v=>String(+v.toFixed(3));
export function routeDesign(d,node,review,rows){
 const v=node.values,description=String(v.processRequirement||'').normalize('NFKC');
 const urs=String(d.processRoutes?.nodes?.length>1?'':d.values.B31||'').normalize('NFKC');
 const schedule=matchedSchedule(v,review);
 const research=/^研发标准号 /m.test(description);
 const feed=description.match(/^提资进料罐 (.+)$/m)?.[1]?.trim();
 const water=/(?:^|[，,。；;\n ])输料泵后补水(?:[，,。；;\s]|$)/.test(urs+ '\n'+description);
 if(!research&&!feed&&!water)return null;
 const notes=[],warnings=[],r=pressureResults(v),basis=review.designBasis;
 const volume=v.C8==='连续式'?null:number(basis==='浓缩倍率'?r.factorFiltrate:basis==='回收率'?r.C16:null);
 const concentrate=v.C8==='连续式'?null:number(basis==='浓缩倍率'?r.factorConcentrate:basis==='回收率'?r.C13:null);
 const hours=number(v.C11),flux=number(v.F7),area=number(v.F11),cores=number(review.cores),shells=number(review.shells);
 if(volume>0&&hours>0&&flux>0&&area>0){
  const needed=volume*1000/hours/flux/area;
  notes.push('每台每批透析 '+fmt(volume)+' m³，需膜面积 '+fmt(needed*area)+' m²，至少 '+Math.ceil(needed-1e-9)+' 支膜元件');
  if(cores>0&&shells>0){
   const available=cores*shells*area*flux*hours/1000;
   if(available+1e-7<volume)warnings.push('现选 '+shells+' 壳每批仅能透析 '+fmt(available)+' m³，缺 '+fmt(volume-available)+' m³。按每壳 '+cores+' 芯至少需 '+Math.ceil(needed/cores-1e-9)+' 壳，须重核排列和泵工况。');
  }
 }
 const external=description.match(/客户外围配套的物料循环罐体积\s*≥\s*([\d.]+)m3[,，]\s*数量(\d+)个/);
 const customer=external?'客户循环罐 ≥'+external[1]+' m³ × '+external[2]:null;
 if(customer)notes.push(customer+'，客户范围，切换方式待确认');
 if(feed)notes.push('进料罐 '+feed+'，供货范围及各台共用关系待确认');
 if(/进料罐低于设备时[^。\n]*破真空阀/.test(description))notes.push('进料罐低于设备时，结合透析止回和现场标高核对回流高点破真空阀，未确认前不计数量');
 if(water)notes.push('补水接在输料泵出口，流量和接口按项目核实');
 const temp=description.match(/^提资来料温度 (.+)$/m)?.[1];
 if(temp)notes.push('提资来料温度 '+temp);
 if(research&&!schedule)warnings.push('当前输入与标准方案不完全匹配，内部管线和设备组合需按当前工况核实。');
 if(schedule?.conflict)warnings.push('内循环换热面积待确认，'+schedule.conflict+'。');
 if(schedule?.match.warning)warnings.push(schedule.match.warning);
 const part=key=>rows.find(x=>x.sourceKey==='cost-'+key&&x.qty!==0);
 const heat=part(35),tank=part(52),filter=part(11);
 const coil=/CIP罐 [^\n]*配换热盘管/.test(description);
 if(heat)notes.push('内循环列管式换热器 '+(heat.spec||'面积待确认'));
 if(v.C25==='需要')notes.push('CIP 罐 '+(v.C7?v.C7+' m³':'容积待确认')+(coil?'，带换热盘管':''));
 const parallel=+review.groupsA===1&&+review.shellsA===shells&&+review.loopGroups===1;
 // The selected arrangement is independent of the pressure-specific bill.
 const explicitLoop=parallel&&shells>0&&cores>0&&v.C8==='批次式'&&
  description.split('\n').some(t=>t.trim()==='内循环'+shells+'支膜壳并联')&&
  !/无内循环|取消内循环/.test(description)&&review.sel_operationProfile!=='批次停机清洗无内循环';
 const loop=parallel&&number(review.loopFlowA)>0?shells*+review.loopFlowA:null;
 if(loop)notes.push('并联 '+shells+' 壳，单壳 '+review.loopFlowA+' m³/h，单组需求 '+fmt(loop)+' m³/h');
 if(v.C24==='需要')notes.push('独立清洗泵，供液接点和回液切换待核');
 else if(v.C25==='需要')notes.push('清洗供液泵及切换接点待核');
 if(water&&/输料泵后补水[^。\n]*或/.test(urs+'\n'+description))warnings.push('补水比例有多个选项，未据此改写加水量。');
 const duty=i=>part(i)?.spec||'';
 const check=part(47);
 const checkValve=!!schedule&&check?.qty>0;
 if(checkValve&&!check.manual){
  const calculated=check.spec?.match(/DN\d+/i)?.[0];
  if(calculated&&calculated!==schedule.checkDN){
   warnings.push('透析总管止回阀计算口径 '+calculated+'，配套清单为 '+schedule.checkDN+'，须核对接口和变径。');
   check.spec='口径待确认';
  }
 }
 if(checkValve)notes.push('透析总管止回阀 '+(check.spec||'接口待核')+'，口径与连接按本项目核对');
 return {showLoop:parallel&&!!(schedule||explicitLoop),checkValve,pump:duty(3),boost:[duty(19),duty(20)].filter(Boolean).join(' / '),circulate:duty(27),notes,warnings,customer,feed,water,parallel:!!schedule&&parallel,loop,heat:heat?.spec||'',hasHeat:!!heat,filter:filter?.per&&filter.qty!==null&&!filter.manualQty?filter.per:null,
  cip:v.C25==='需要'&&!!tank,coil,volume,concentrate,shells,cores,mode:v.C9,pressure:v.F14,independent:v.C24==='需要'};
}

// Functional routes. Off-page returns identify destinations without assigning
// valve positions, individual nozzles or a pump arrangement to a group.
export function drawDesign(m,top,{text,line,box}){
 const d=m.routeDesign;
 const label=(x,y,s,layer='UNIT',h=3)=>text(x,top-y,s,layer,h);
 const block=(x,y,w,title,sub='',layer='UNIT')=>{
  box(x,top-y,w,20,layer);label(x+4,y+8,title,layer);
  if(sub)label(x+4,y+16,sub,layer,2.6);
 };
 const flow=(points,layer='FLOW')=>{
  const p=points.map(([x,y])=>[x,top-y]);
  for(let i=1;i<p.length;i++)line(p[i-1],p[i],layer);
  const [x,y]=p.at(-1),[a,b]=p.at(-2),z=Math.hypot(x-a,y-b),u=(x-a)/z,v=(y-b)/z;
  for(const k of [-1,1])line([x-4*u+k*1.7*v,y-4*v-k*1.7*u],[x,y],layer);
 };
 const product=d.volume==null?'':fmt(d.volume)+' m³/批';
 const concentrate=d.concentrate==null?'':fmt(d.concentrate)+' m³/批';
 label(0,0,m.ref+'   '+m.type+'   单台工艺路线（初步设计）','UNIT',5);
 label(0,12,'生产','NOTE');
 block(0,23,104,d.customer||(d.feed?'进料罐':'进料接口'),d.customer?'客户供货 · 切换另核':(d.feed||'供货范围待确认'),'NOTE');
 block(128,23,54,'输料泵',d.pump);
 flow([[104,33],[128,33]]);
 if(d.water){label(185,4,'补水');flow([[196,8],[196,33]]);}
 if(d.parallel){
  block(210,23,64,'袋式过滤',d.filter?d.filter+' 台/单机':'数量待确认');
  block(297,23,63,'增压段',d.boost||'泵组合按清单核对');
  flow([[182,33],[210,33]]);flow([[274,33],[297,33]]);flow([[360,33],[398,33]]);
 }else{
  block(210,23,150,'进膜前处理与增压','具体配置及接点待核');
  flow([[182,33],[210,33]]);flow([[360,33],[398,33]]);
 }
 block(398,23,78,d.showLoop?'并联膜组':'膜分离',d.showLoop?d.shells+' 壳 × '+d.cores+' 芯/壳':m.type);
 block(545,4,80,'透析液出口',product);block(545,45,80,'浓缩液出口',concentrate);
 flow([[476,28],[516,28],[516,14],[545,14]]);
 if(d.checkValve){
  label(481,20,'总管止回','FLOW',2.6);
  for(const [a,b] of [[[490,25],[490,31]],[[490,25],[497,28]],[[490,31],[497,28]],[[497,25],[497,31]]])line([a[0],top-a[1]],[b[0],top-b[1]],'FLOW');
 }
 flow([[476,38],[516,38],[516,55],[545,55]]);
 if(d.showLoop){
  block(292,75,184,'内循环泵'+(d.hasHeat?' / 列管式换热器':''),[d.circulate,d.loop?fmt(d.loop)+' m³/h':'',d.hasHeat?(d.heat||'面积待确认'):''].filter(Boolean).join('   '));
  flow([[496,38],[496,85],[476,85]]);flow([[292,85],[277,85],[277,57],[380,57],[380,33]]);
  if(d.customer){flow([[531,55],[531,111],[49,111],[49,43]]);label(60,106,'浓缩液回客户循环罐 · 与收料切换');}
 }
 let y=d.showLoop?133:72;
 if(d.cip){
  label(0,y,'清洗   '+(d.mode||'方式待确认'),'NOTE');y+=10;
  block(0,y,104,'CIP 罐',d.coil?'带换热盘管':'','COMMON');
  block(145,y,108,d.independent?'独立清洗泵':'清洗供液切换','接点待核','COMMON');
  block(303,y,95,'膜组清洗','按清洗工况切换','COMMON');
  flow([[104,y+10],[145,y+10]],'COMMON');flow([[253,y+10],[303,y+10]],'COMMON');
  if(d.parallel){
   flow([[398,y+5],[540,y+5],[540,y+50],[25,y+50],[25,y+20]],'COMMON');
   flow([[398,y+15],[495,y+15],[495,y+34],[69,y+34],[69,y+20]],'COMMON');
   label(409,y+1,'透析侧清洗回罐','COMMON');label(409,y+24,'浓液侧清洗回罐','COMMON');
   y+=64;
  }else{label(415,y+12,'清洗回流、排放接点待确认','NOTE');y+=34;}
 }
 for(const s of [...d.notes,...d.warnings]){
  for(const t of s.match(/.{1,105}/gu)||[]){label(0,y,t,'NOTE');y+=8}
 }
 return top-y-25;
}
