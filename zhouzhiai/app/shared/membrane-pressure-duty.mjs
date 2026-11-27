// These four tagged points belong to the single-loop coil reference flow.
// Use a same-duty suction pressure and actual operating pump heads. The
// cumulative correction includes losses, elevation and velocity-head change.
export const pressurePoints = [
  {id:'feedPI',label:'保安过滤器入口',heads:['pump0Head']},
  {id:'filterPI',label:'保安过滤器出口',heads:['pump0Head']},
  {id:'memInPI',label:'膜组入口',heads:['pump0Head','pump1Head','pump3Head']},
  {id:'memOutPI',label:'膜组出口',heads:['pump0Head','pump1Head','pump3Head']},
];

const catalogUrl = 'https://www.wika.com/media/Others/IT-IT/std_catalogue_2025_2026_en_co.pdf';
const gauge = {
  name:'WIKA 232.50 NS100 · G 1/2 B', type:'PI',
  spans:[0.6,1,1.6,2.5,4,6,10,16,25,40,60,100,160,250,400,600,1000],
  working:span=>span*0.9, peak:span=>span*1.3,
  source:'WIKA PM 02.02，2025-03，第5页 NS100；标准目录第42页',
  url:'https://www.wika.com/media/Data-sheets/Pressure/Pressure-gauges/ds_pm0202_en_co.pdf',
};
const transmitter = {
  name:'WIKA A-10 · G 1/4 A · NBR', type:'PIT',
  spans:[0.05,0.1,0.16,0.25,0.4,0.6,1,1.6,2.5,4,6,10,16,25,40,60,100,160,250,400,600],
  working:span=>span,
  peak:span=>span<=0.1?0.2:span<=0.4?1:span<1.6?3:Math.min(span*2,858),
  source:'WIKA PE 81.60，2026-02，第4–5页；标准目录第12页',
  url:'https://www.wika.com/media/Data-sheets/Pressure/Pressure-sensors/ds_pe8160_en_co.pdf',
};
const instruments = [gauge, transmitter];
const balanceSource = '研发准则正文6–7页、实操案例泵选型及 DOE-HDBK-1012/3-92 扩展伯努利方程';
const balanceUrl = 'https://www.energy.gov/sites/default/files/2026-04/DOE-HDBK-1012-92_VOL3.pdf';
const fieldKey = (point, field) => 'pressureDuty_'+point.id+'_'+field;
const group = '压力测点与量程';
const numeric = (key,label,unit,extra={}) => ({key,label,unit,type:'number',group,min:-1000,max:10000,...extra});
const evidence = (key,label) => ({key,label,type:'text',group});
export const pressureDutyFields = [
  numeric('pressureDutySuction','输料泵吸入口表压','bar(g)'),
  evidence('pressureDutyHydraulicSource','同一生产工况的水力依据及版本'),
  ...pressurePoints.flatMap(point=>[
    numeric(fieldKey(point,'Correction'),point.label+'累计水头修正','m',{
      hint:'从输料泵吸入口到本测点的压损＋高差＋速度水头变化。膜组出口应计入膜组压降。',
    }),
    numeric(fieldKey(point,'Min'),point.label+'最低工作表压','bar(g)'),
    numeric(fieldKey(point,'Max'),point.label+'最高工作表压（含波动）','bar(g)'),
    numeric(fieldKey(point,'Peak'),point.label+'短时峰值表压','bar(g)'),
    evidence(fieldKey(point,'Source'),point.label+'生产、清洗工况与峰值依据'),
    {key:fieldKey(point,'Catalog'),label:point.label+'参考仪表',options:instruments.map(c=>c.name),group},
  ]),
];

const text = raw => typeof raw==='string'?raw.trim():'';
const number = raw => /^-?\d+(?:\.\d)?$/.test(text(raw))&&Number.isFinite(Number(raw))?Number(raw):null;
const fmt = v => Number(v.toFixed(3)).toString();

export function pressurePointType(point,controlMode) {
  return controlMode==='触摸屏半自动'||point.heads.length>1?'PIT':'PI';
}

export function pressurePointDuties(values,review,caseLinks=[]) {
  const pressure=number(values.F14),control=values.C20;
  if(values.C8!=='批次式'||values.C9!=='停机 CIP'||number(review.groupsA)!==1||
     number(review.groupsB)>0||!(pressure>0)||pressure>40||
     !['工控机全自动','触摸屏全自动','触摸屏半自动'].includes(control))return {};
  const suction=number(review.pressureDutySuction), rho=number(review.density), limit=number(values.F14);
  const hydraulicSource=text(review.pressureDutyHydraulicSource);
  const automaticHeads=new Set(caseLinks);
  return Object.fromEntries(pressurePoints.map(point=>{
    const type=pressurePointType(point,values.C20);
    const get=field=>review[fieldKey(point,field)];
    const correction=number(get('Correction')), heads=point.heads.map(key=>number(review[key]));
    const pathReady=heads.every((head,index)=>head>0&&!automaticHeads.has(point.heads[index]));
    const calculated=suction!==null&&rho>0&&correction!==null&&hydraulicSource&&pathReady;
    const working=calculated?suction+rho*9.80665*(heads.reduce((total,h)=>total+h,0)-correction)/100000:null;
    const min=number(get('Min')),max=number(get('Max')),peak=number(get('Peak')),source=text(get('Source'));
    const hasEnvelope=source&&min!==null&&max!==null&&peak!==null&&peak>0;
    const catalog=instruments.find(c=>c.name===get('Catalog'));
    const missingWork='缺吸入口表压、介质密度、同一生产工况实际扬程或到测点的水头修正及依据。案例关联的选泵扬程不用于反推。';
    const workingNote=working===null?missingWork:'计算生产点 '+fmt(working)+' bar(g)。';
    const base={id:point.id,type,label:point.label,workingBar:working,range:null,
      sources:working===null?[]:[{source:hydraulicSource,rule:balanceSource,url:balanceUrl,workingBar:working,suctionBar:suction,density:rho,headKeys:point.heads,heads,correctionHead:correction}],
    };
    const result=(status,reason)=>[point.id,{...base,status,reason:workingNote+reason}];
    if(working!==null&&limit>0&&working>limit+1e-8||
       hasEnvelope&&(min>max||max>peak||limit>0&&peak>limit+1e-8||
       working!==null&&(working<min-1e-8||working>max+1e-8))){
      return result('conflict','测点计算压力、工作区间、短时峰值或设计最高压力存在冲突，量程待确认。');
    }
    if(!hasEnvelope)return result('pending','需核实本测点生产与清洗的工作表压区间、短时峰值及来源。');
    if(min<0)return result('pending','工况含负表压，当前正压档不适用，需按厂家复合量程核对。');
    if(!catalog)return result('pending','请选择有厂家依据的参考仪表，或按实际型号核对量程。');
    if(catalog.type!==type)return result('conflict','参考仪表类型与当前控制方式所用测点类型不一致。');
    const span=catalog.spans.find(s=>max<=catalog.working(s)+1e-8&&peak<=catalog.peak(s)+1e-8);
    if(!span)return result('conflict','参考仪表标准档中无同时满足工作压力和短时峰值的量程。');
    const range={text:'0–'+fmt(span/10)+' MPa',spanBar:span,workingLimitBar:catalog.working(span),
      peakLimitBar:catalog.peak(span),profile:catalog.name,windowBar:[min,max],peakBar:peak};
    base.range=range;
    base.sources.push({source,windowBar:[min,max],peakBar:peak},
      {source:catalog.source,url:catalog.url,catalogUrl,...range});
    return result('recommendation',range.text+' 为厂家标准量程候选，接口、介质及温度适用性需核对。');
  }));
}

// Pump head is a signed-off design input for this topology, not itself a pipe
// pressure rating. Keep the location of the supporting instrument explicit.
export function productionHeadChecks(graph, review, duties, pipes) {
 if (!graph || graph.decision?.mode !== 'batch-one-loop') return [];
 const paths=[
  ['feed-pump','过滤器进口','feedPI',['pump0Head']],
  ['booster-in','增压泵进口','filterPI',['pump0Head']],
  ['booster__loopMix','增压泵出口',null,['pump0Head','pump1Head']],
  ['membrane-in','膜组进口','memInPI',['pump0Head','pump1Head','pump3Head']],
  ['loop-return','膜组出口','memOutPI',['pump0Head','pump1Head','pump3Head']]
 ];
 return paths.map(([link,label,point,keys])=>{
  const heads=keys.map(key=>number(review[key]));
  const pumpHead=heads.every(h=>h>0)?heads.reduce((a,b)=>a+b,0):null;
  const measurement=duties[point];
  const workingBar=measurement?.workingBar??null;
  const pipe=pipes.find(p=>p.link===link);
  const rating=/^PN(\d+(?:\.\d+)?)$/.exec(pipe?.pressure||'');
  const peak=point?number(review[fieldKey(point,'Peak')]):null;
  const high=point?number(review[fieldKey(point,'Max')]):null;
  const peakBar=point && text(review[fieldKey(point,'Source')]) && high!==null && high>=0 && peak>0 && peak>=high ? peak : null;
  const exceeded=rating && [workingBar,peakBar].some(p=>p!==null && p>Number(rating[1]));
  const conflict=measurement?.status==='conflict'||exceeded;
  return {link,label,point,pumpHead,headKeys:keys,workingBar,peakBar,pressure:pipe?.pressure||null,
   status:conflict?'conflict':workingBar!==null||peakBar!==null?'reference':'pending',
   source:'实操案例工艺配件选型；研发准则第6–7页；项目泵扬程及对应测点',
   reason:conflict?'测点工况或所列管段压力等级存在冲突':workingBar!==null||peakBar!==null?'按已知生产点或有依据的压力峰值核查；核定等级仍需完整工况和材料温压条件':'可核对泵扬程之和；入口表压、介质密度及至该处的水头修正须有同工况依据'};
 });
}
