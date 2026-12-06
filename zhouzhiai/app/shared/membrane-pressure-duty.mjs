import {seriesDuty} from './membrane-standard-design.mjs';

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
// Design coverage is separate from a verified working and peak pressure check.
export function designCoverage(type,bar){
 const c=instruments.find(x=>x.type===type);
 const span=Number.isFinite(bar)&&bar>0&&c?.spans.find(s=>c.working(s)>=bar);
 return span?{text:'0–'+fmt(span/10)+' MPa',spanBar:span,requiredBar:bar,source:c.source,url:c.url}:null;
}
const balanceSource = '研发准则正文6–7页、实操案例泵选型及 DOE-HDBK-1012/3-92 扩展伯努利方程';
const balanceUrl = 'https://www.energy.gov/sites/default/files/2026-04/DOE-HDBK-1012-92_VOL3.pdf';
const fieldKey = (point, field) => 'pressureDuty_'+(typeof point==='string'?point:point.id)+'_'+field;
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
// Only reject whole placeholder labels. A dated record can mention other open issues.
function evidenceText(raw) {
  const source=text(raw);
  const label=source.normalize('NFKC').replace(/[\s。.!！?？:：]+/g,'');
  return /^(?:[-—–_/]+|待(?:确认|核实|核对|补充|提供|填写|定)|未(?:确认|核实|提供|填写|知|定)|无(?:依据|资料|数据|来源)?|暂无(?:依据|资料|数据|来源)?|不详|不确定|不适用|TBD|TBC|N\/?A|UNKNOWN|NULL|NONE)$/i.test(label)?'':source;
}
const number = raw => /^-?\d+(?:\.\d)?$/.test(text(raw))&&Number.isFinite(Number(raw))?Number(raw):null;
const fmt = v => Number(v.toFixed(3)).toString();

export function pressurePointType(point,controlMode) {
  return controlMode==='触摸屏半自动'||point.heads.length>1?'PIT':'PI';
}

// An extra pump alone does not establish a series path. The same flow must
// traverse both boosters on the selected standard route or the verified graph.
export function upstreamHeadKeys(review,context={}) {
  const standard=seriesDuty(context.standardName,number(review.shells));
  const second=number(review.pump2Count);
  const series=context.seriesBooster??Boolean(standard);
  if(!series)return second>0||number(review.pump1Count)>1?null:['pump0Head','pump1Head'];
  const flow=number(review.pump0Flow);
  if(second!==1||number(review.pump0Count)!==1||number(review.pump1Count)!==1||
     number(review.cores)!==4||!(flow>0)||number(review.pump1Flow)!==flow||number(review.pump2Flow)!==flow)return null;
  return ['pump0Head','pump1Head','pump2Head'];
}
export function pressurePointDuties(values,review,caseLinks=[],context={}) {
  const pressure=number(values.F14),control=values.C20;
  if(values.C8!=='批次式'||values.C9!=='停机 CIP'||number(review.groupsA)!==1||
     number(review.groupsB)>0||!(pressure>0)||pressure>40||
     !['工控机全自动','触摸屏全自动','触摸屏半自动'].includes(control))return {};
  const suction=number(review.pressureDutySuction), rho=number(review.density), limit=number(values.F14);
  const hydraulicSource=evidenceText(review.pressureDutyHydraulicSource);
  const automaticHeads=new Set(caseLinks);
  return Object.fromEntries(pressurePoints.map(point=>{
    const type=pressurePointType(point,values.C20);
    const get=field=>review[fieldKey(point,field)];
    const upstream=upstreamHeadKeys(review,context);
    const headKeys=point.heads.includes('pump1Head')?(upstream?[...upstream,'pump3Head']:[]):point.heads;
    const correction=number(get('Correction')), heads=headKeys.map(key=>number(review[key]));
    // A stale single-loop layout cannot establish hydraulic duties after switching to no recirculation. Explicit point records remain independent.
    const pathReady=review.sel_operationProfile!=='批次停机清洗无内循环'&&headKeys.length>0&&heads.every((head,index)=>head>0&&!automaticHeads.has(headKeys[index]));
    const calculated=suction!==null&&rho>0&&correction!==null&&hydraulicSource&&pathReady;
    const working=calculated?suction+rho*9.80665*(heads.reduce((total,h)=>total+h,0)-correction)/100000:null;
    const min=number(get('Min')),max=number(get('Max')),peak=number(get('Peak')),source=evidenceText(get('Source'));
    const hasEnvelope=source&&min!==null&&max!==null&&peak!==null&&peak>0;
    const catalog=instruments.find(c=>c.name===get('Catalog'))||
      (context.autoProfile&&!text(get('Catalog'))?instruments.find(c=>c.type===type):null);
    const missingWork=review.sel_operationProfile==='批次停机清洗无内循环'?'无内循环配置与单组循环排列冲突，暂停按原路径推算测点压力。':!headKeys.length?'增压泵串并联关系、数量或同工况流量未核实。':'缺吸入口表压、介质密度、同一生产工况实际扬程或到测点的水头修正及依据。案例关联的选泵扬程不用于反推。';
    const workingNote=working===null?missingWork:'计算生产点 '+fmt(working)+' bar(g)。';
    const base={id:point.id,type,label:point.label,workingBar:working,range:null,
      sources:working===null?[]:[{source:hydraulicSource,rule:balanceSource,url:balanceUrl,workingBar:working,suctionBar:suction,density:rho,headKeys,heads,correctionHead:correction}],
    };
    const result=(status,reason)=>[point.id,{...base,status,reason:workingNote+reason}];
    // A missing third value cannot cancel a contradiction between two documented pressures.
    const above=(a,b)=>a!==null&&b!==null&&a>b+1e-8;
    const exceedsDesign=above(working,limit)||!!source&&[min,max,peak].some(v=>above(v,limit));
    const inconsistent=!!source&&(above(min,max)||above(min,peak)||above(max,peak)||
      above(min,working)||above(working,max)||above(working,peak));
    if(exceedsDesign||inconsistent){
      base.pressureConflict=true;
      if(source)base.sources.push({source,windowBar:[min,max],peakBar:peak});
      const known=source?[['最低',min],['最高',max],['峰值',peak]].filter(([,v])=>v!==null).map(([k,v])=>k+v).join('、'):'';
      return result('conflict',(known?known+' bar(g)。':'')+(exceedsDesign?'超过设计最高压力 '+limit+' bar。':'工作区间、短时峰值或计算压力互相矛盾。')+'请核对测点工况，量程待确认。');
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
  ...(graph.decision.budget?.seriesBooster?[
    ['booster__booster2','一级增压泵出口',null,['pump0Head','pump1Head']],
    ['booster2__loopMix','二级增压泵出口',null,['pump0Head','pump1Head','pump2Head']]
  ]:[['booster__loopMix','增压泵出口',null,['pump0Head','pump1Head']]]),
  ['membrane-in','膜组进口','memInPI',['pump0Head','pump1Head','pump3Head']],
  ['loop-return','膜组出口','memOutPI',['pump0Head','pump1Head','pump3Head']]
 ];
 return paths.map(([link,label,point,keys])=>{
  if(graph.decision.budget?.seriesBooster&&keys.includes('pump3Head'))keys.splice(2,0,'pump2Head');
  const heads=keys.map(key=>number(review[key]));
  const pumpHead=heads.every(h=>h>0)?heads.reduce((a,b)=>a+b,0):null;
  const measurement=duties[point];
  const workingBar=measurement?.workingBar??null;
  const pipe=pipes.find(p=>p.link===link);
  const rating=/^PN(\d+(?:\.\d+)?)$/.exec(pipe?.pressure||'');
  const source=point&&evidenceText(review[fieldKey(point,'Source')]);
  const peakBar=source?number(review[fieldKey(point,'Peak')]):null;
  const highBar=source?number(review[fieldKey(point,'Max')]):null;
  const known=[workingBar,highBar,peakBar].filter(p=>p!==null);
  // Catalogue/type mismatches are instrument issues, not a pipe pressure violation.
  const conflict=!!rating&&known.some(p=>p>Number(rating[1])+1e-8);
  return {link,label,point,pumpHead,headKeys:keys,workingBar,peakBar,...(highBar!==null?{highBar}:{}),pressure:pipe?.pressure||null,
   status:conflict?'conflict':known.length?'reference':'pending',
   source:'实操案例工艺配件选型；研发准则第6–7页；项目泵扬程及对应测点',
   reason:conflict?'有依据的测点压力超过所列管段等级，请复核工况和等级':measurement?.pressureConflict?'测点工况矛盾，管段等级需复核':known.length?'按已知生产点或有依据的最高压力、峰值核查；核定等级仍需完整工况和材料温压条件':'可核对泵扬程之和；入口表压、介质密度及至该处的水头修正须有同工况依据'};
 });
}
