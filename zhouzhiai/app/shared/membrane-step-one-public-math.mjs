export function calculatePublicModule(kind,values){
 const out={},warnings=[];
 const n=k=>{const r=values['pub_'+k];if(typeof r!=='string'||!r.trim())return null;const x=Number(r);return Number.isFinite(x)?x:null;};
 const finite=x=>x!==null&&Number.isFinite(x),nn=x=>finite(x)&&x>=0,pos=x=>finite(x)&&x>0;
 const div=(a,b)=>nn(a)&&pos(b)?a/b:null,mul=(...a)=>a.every(nn)?a.reduce((x,y)=>x*y,1):null;
 const pct=k=>{const v=n(k);return nn(v)&&v<=100?v/100:null;};
 const integer=k=>{const v=n(k);return pos(v)&&Number.isInteger(v)?v:null;};
 const online=()=>{const v=integer('online'),total=Number(values.deviceCount);if(v!==null&&Number.isFinite(total)&&total>0&&v>total){warnings.push('同时运行台数不能大于本节点台数。');return null;}return v;};
 const difference=(a,b,label)=>{if(!nn(a)||!nn(b))return null;if(b>a){warnings.push(label+'出水浓度高于进水，本组去除负荷暂不计算。');return null;}return a-b;};
 const q=n('q');
 if(kind==='media'){
  out.areaTotal=div(q,n('rate'));out.areaEach=div(out.areaTotal,online());out.diameter=pos(out.areaEach)?Math.sqrt(4*out.areaEach/Math.PI):null;out.bedEach=mul(out.areaEach,n('bedDepth'));out.bwFlow=mul(out.areaEach,n('bwRate'));out.bwVolume=div(mul(out.bwFlow,n('bwMinutes')),60);out.bwDaily=mul(out.bwVolume,n('bwCycles'),online());
 }else if(kind==='resin'){
  out.resinTotal=div(q,n('bv'));out.resinEach=div(out.resinTotal,online());out.bedArea=div(out.resinEach,n('depth'));out.metalLoad=div(mul(q,difference(n('cin'),n('cout'),'目标金属')),1000);out.runtime=div(mul(out.resinTotal,n('capacity')),out.metalLoad);out.regenLiquid=mul(out.resinTotal,n('regenBV'));out.rinseLiquid=mul(out.resinTotal,n('rinseBV'));
  if(pos(n('cycleHours'))&&pos(out.runtime)&&n('cycleHours')>out.runtime)warnings.push('计划运行周期超过按动态容量估算的负荷时长，需核对穿透曲线与备用/再生安排。');
 }else if(kind==='ed'||kind==='bmed'){
  const stacks=integer('stacks');out.current=mul(n('currentDensity'),n('areaOne'));out.dcPower=div(mul(n('voltage'),out.current,stacks),1000);
  if(kind==='ed'){
   out.recovery=nn(n('product'))&&pos(q)&&n('product')<=q?n('product')/q*100:null;if(nn(n('product'))&&pos(q)&&n('product')>q)warnings.push('淡水流量不能大于进水流量。');out.membraneArea=mul(2,integer('pairs'),n('areaOne'),stacks);out.dcSEC=div(out.dcPower,n('product'));
   if(pos(n('currentDensity'))&&pos(n('limitingDensity'))&&n('currentDensity')>n('limitingDensity'))warnings.push('设计电流密度超过填写的实验允许上限，需调整工作点。');
  }else{out.bpmArea=mul(integer('bpmCount'),n('areaOne'),stacks);out.acidMass=div(mul(n('acidConc'),n('acidFlow'),n('acidMW')),1000000);out.baseMass=div(mul(n('baseConc'),n('baseFlow'),n('baseMW')),1000000);}
 }else if(kind==='freeze'){
  let dt=finite(n('feedTemp'))&&finite(n('outTemp'))?n('feedTemp')-n('outTemp'):null;if(finite(dt)&&dt<0){warnings.push('操作温度高于进料温度，降温负荷计算前提不成立。');dt=null;}
  out.sensible=div(mul(n('massFlow'),n('cp'),dt),3600);
  const ice=nn(n('iceRate'))&&pos(n('massFlow'))&&n('iceRate')<=n('massFlow')?n('iceRate'):null;if(nn(n('iceRate'))&&pos(n('massFlow'))&&n('iceRate')>n('massFlow'))warnings.push('冰产量超过进料质量流量，需重新核对物料平衡。');
  out.latentDuty=div(mul(ice,n('latent')),3600);out.coldSubtotal=nn(out.sensible)&&nn(out.latentDuty)?out.sensible+out.latentDuty:null;out.compressor=div(out.coldSubtotal,n('cop'));out.vessel=mul(div(n('massFlow'),n('density')),n('residence'));
  if(nn(n('crystalRate'))&&n('crystalRate')>0)warnings.push('本小计尚未计入盐/溶质结晶热；不能作为完整制冷机选型负荷。');
 }else if(kind==='mbr'){
  out.bioVolume=mul(q,n('hrt'));const available=pct('availability');out.memArea=pos(available)?div(mul(n('peak'),1000),mul(n('flux'),available)):null;const raw=div(out.memArea,n('unitArea'));out.modules=nn(raw)?Math.ceil(raw):null;out.selectedArea=mul(out.modules,n('unitArea'));const hours=n('hours');out.codLoad=nn(hours)&&hours<=24?div(mul(q,hours,difference(n('codIn'),n('codOut'),'COD')),1000):null;
 }else if(kind==='edi'){
  const product=n('product'),parallel=integer('parallel');out.recovery=nn(product)&&pos(q)&&product<=q?product/q*100:null;if(nn(product)&&pos(q)&&product>q)warnings.push('目标产水量不能大于进水量。');const raw=div(product,n('rated'));out.requiredModules=nn(raw)?Math.ceil(raw):null;out.ratedTotal=mul(parallel,n('rated'));out.dcPower=div(mul(parallel,n('voltage'),n('current')),1000);out.dcSEC=div(out.dcPower,product);if(nn(out.ratedTotal)&&pos(product)&&out.ratedTotal<product)warnings.push('所选模块的额定产水量合计不足，需核对模块数量和实际工况。');
 }else if(kind==='clarifier'){
  const peak=n('peak'),recycle=div(n('recycle'),100);out.areaTotal=div(peak,n('loading'));out.areaEach=div(out.areaTotal,online());out.recycleFlow=mul(peak,recycle);out.flocVolume=nn(recycle)?div(mul(peak,1+recycle,n('flocTime')),60):null;out.coagMass=div(mul(q,n('coag')),1000);out.polymerMass=div(mul(q,n('polymer')),1000);out.ssRemoved=div(mul(q,difference(n('ssIn'),n('ssOut'),'SS')),1000);out.sludgeLower=div(out.ssRemoved,n('underflow'));
 }else if(kind==='press'){
  out.dryDaily=mul(n('feedDaily'),n('density'),pct('solids'));out.wetDaily=div(out.dryDaily,pct('cakeSolids'));out.cakeVolume=div(out.wetDaily,n('cakeDensity'));const hours=n('hours'),raw=pos(hours)&&hours<=24?div(hours,n('cycle')):null;out.cycles=nn(raw)?Math.floor(raw):null;
  if(out.cycles===0)warnings.push('每日运行时间不足一个完整周期，不能核对该批次处理能力。');out.requiredVolume=div(out.cakeVolume,mul(online(),out.cycles));out.availableDaily=mul(n('chamber'),online(),out.cycles);out.margin=finite(out.availableDaily)&&finite(out.cakeVolume)?out.availableDaily-out.cakeVolume:null;if(finite(out.margin)&&out.margin<0)warnings.push('所选滤室容积的日处理能力不足，需调整台数、容积或周期。');
 }
 for(const k of Object.keys(out))if(!finite(out[k]))out[k]=null;
 return {outputs:out,warnings:[...new Set(warnings)]};
}

