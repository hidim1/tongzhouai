import {designCoverage} from '../shared/membrane-pressure-duty.mjs';
import {closedCipCircuit} from './membrane-common-duty.mjs';
import {identifyPump,interpolatePump,motorPowerSpec,pumpManual} from './membrane-pump-evidence.mjs';

const text=x=>String(x??'').trim();
const num=x=>text(x)&&Number.isFinite(Number(x))?Number(x):null;
const positive=x=>num(x)>0;
const asSource='南元 AS/AC 手册 PDF 第4、22页，AS64 系列最大压力30 bar，清水性能表';
const as64=[
 ['10-1',5.5,27,25,23,21,20,18,15],['10',7.5,30,29.5,29,28,27,26,24],
 ['20-2',11,53,51,47,43,41,37,30],['20',15,60,59,58,55,54,52,48],
 ['30-2',18.5,83,81,76,71,68,63,54],['30',22,90,89,86,83,81,78,68],
 ['40-2',30,113,110,105,98,95,89,78],['40',30,128,124,119,114,111,108,102],
 ['50-2',37,143,140,133,126,122,115,102],['50',37,160,155,149,143,140,135,128],
 ['60-2',45,173,170,162,153,149,141,126],['60',45,180,178,173,165,162,156,144],
 ['70-2',55,203,199,191,181,176,167,150],['70',55,210,207,201,193,189,182,168],
 ['80-2',55,233,229,220,208,203,193,174],['80',55,240,237,230,220,216,208,192],
 ['90-2',75,261,258,250,239,233,222,199],['90',75,271,268,261,250,245,235,216],
 ['100-2',75,292,288,280,268,260,248,221],['100',75,301,298,291,279,272,261,240]
].map(([suffix,kw,...heads])=>({model:'AS64-'+suffix,kw,bar:30,source:asSource,
 // interpolatePump expects a shut-off point at index zero. No extrapolation below 30.
 points:[null,...heads.map((h,i)=>[[30,40,50,60,64,70,80][i],h])]}));

function curves(model,brand,connection,bar,checkFilter){
 const key=text(model).toUpperCase().replace(/\s/g,'');
 const out=[];
 if(!brand||/^(南元|南元泵业|NYUAN)$/i.test(brand))
  out.push(...as64.filter(p=>!key||key===p.model));
 if(!brand||/^(南方|南方泵|南方泵业|CNP)$/i.test(brand)){
  // Include the verified high-pressure 125 family for high pressure or a bag-filter shutoff check.
  // An explicit full model can also use the other documented families.
  for(const m of pumpManual.models){
   const name=key||'CDMF'+m.model;
   if(key?!['CDM'+m.model,'CDMF'+m.model].includes(key):m.family!=='65'&&!((bar>30||checkFilter)&&m.family==='125'))continue;
   const id=identifyPump(name,connection);
   if(id.state!=='recognized'||id.portReference?.connectionUnavailable||!id.rating)continue;
   out.push({model:name,kw:m.motorRatedKw,bar:id.rating,points:m.points,source:pumpManual.source+' '+m.sourcePage});
  }
 }
 return out;
}

export function screenDuties({model,brand,connection,bar,duties,density,checkFilter=false}){
 if(!positive(bar)||!duties.length||duties.some(d=>!positive(d.q)||!positive(d.h)))return [];
 const matches=[];
 for(const p of curves(model,text(brand),connection,bar,checkFilter)){
  if(p.bar<bar)continue;
  const samples=[...duties];
  for(const d of duties)if(positive(d.fromQ)){
   for(const row of p.points)if(row&&row[0]>=d.fromQ&&row[0]<d.q)samples.push({...d,q:row[0]});
   samples.push({...d,q:d.fromQ});
  }
  const points=samples.map(d=>({...d,available:interpolatePump(p.points,d.q)}));
  if(points.some(d=>!(d.available>=d.h)||density>0&&density*9.80665*d.q*d.h/3600000>p.kw))continue;
  matches.push({shutoff:p.points[0]?.[1]??null,model:p.model,kw:p.kw,bar:p.bar,source:p.source,points,
   excess:Math.max(...points.map(d=>d.available/d.h-1))});
 }
 return matches.sort((a,b)=>a.excess-b.excess||a.kw-b.kw);
}

function loopCleaningFlow(pipes,feed){
 // In a verified single recycle circuit Q_header = Q_feed + Q_recycle.
 const readings=[];
 for(const p of pipes){
  if(!['membrane-in','loop-return'].includes(p.link)||!text(p.cipFlow))continue;
  if(!p.source||p.eligible===false||!p.graphPresent||!positive(p.cipFlow)||!positive(feed))return null;
  readings.push(num(p.cipFlow)+(p.link==='loop-return'?feed:0));
 }
 return readings.length&&readings[0]>=feed&&readings.every(q=>Math.abs(q-readings[0])<1e-6)?readings[0]:null;
}

export function temperatureDuty(v){
 const range=text(v.F13).replace(/°C|℃/gi,'').match(/^\s*(-?\d+(?:\.\d+)?)\s*(?:-|–|—|~|～|至)\s*(-?\d+(?:\.\d+)?)\s*$/);
 if(!range||!text(v.F12)||!text(v.C28)||!['停机 CIP','不停机 CIP'].includes(v.C9))return null;
 const values=[Number(range[1]),Number(range[2]),num(v.F12),num(v.C28)];
 if(values.some(t=>t===null||t<0||t>=100)||values[0]>values[1])return null;
 if(text(v.C35)&&v.C35!=='不需要'||text(v.F28)&&num(v.F28)!==0)return null;
 if(!text(v.C35)&&num(v.F28)!==0)return null;
 return {span:'0–100 ℃',temperatures:values,source:'5、8、12、18壳标准案例温度传感器共同量程；按控温、来料和清洗温度核对。异常温度、报警上限及精度待复核'};
}

// Initial sizing only. Never write proposed bounds into measured duties or user input.
function initialBasis(entries,r,design,graph){
 // A user may confirm just the number of filters. In that case the
 // generated single-bag topology survives even when the model label changes.
 const bag=entries.find(e=>{
  if(e.key!=='cost-11'||e.configuration==='excluded'||!positive(e.quantity))return false;
  const declared=[r.bom11Model,e.inputDeclaration?.model].filter(text).join(' ');
  if(/多袋|双袋|滤芯式|筒式|非单袋|待定|待确认/.test(declared+' '+e.model))return false;
  if(/单袋式/.test(e.model))return true;
  const ids=e.partIds||[],count=Number(graph?.decision?.budget?.bags);
  return !declared&&count===Number(e.quantity)&&count>0&&count<=6&&
   ids.length===count&&new Set(ids).size===count&&ids.every(id=>/^bag\d+$/.test(id))&&
   positive(r.pump0Flow)&&positive(r.cipFlow)&&count>=Math.ceil(Number(r.pump0Flow)/20)&&
   count>=Math.ceil(Number(r.cipFlow)/30);
 });
 if(!bag||r.selectionApplication!=='工业物料'||r.sel_operationProfile!=='批次停机清洗有内循环'||
    !closedCipCircuit(graph)||!positive(design)||!positive(r.pump0Flow)||!positive(r.cipFlow)||
    (text(r.density)&&!positive(r.density)))return null;
 const rho=num(r.density)||1000;
 const feed=text(r.pump0Head)?[num(r.pump0Head),num(r.pump0Head)]:[30,50];
 if(!positive(feed[0])||!positive(r.cipFeedHead))return null;
 const perM=rho*9.80665/100000;
 return {feed,perM,lowSide:Math.max(feed[1],num(r.cipFeedHead))*perM<=6&&design>=6};
}
function initialRanges(entries,r,design,basis,points,result){
 if(!basis||text(r.pressureDutySuction)||text(r.pressureDutyHydraulicSource))return;
 for(const e of entries){
  const ids=e.partIds||[];
  if(!ids.length||e.configuration==='excluded'||!positive(e.quantity)||e.inputDeclaration?.model||e.brand||
     text(r['bom'+e.key.slice(5)+'Model'])||!e.model?.includes('量程待确认'))continue;
  const low=ids.every(k=>['feedPI','filterPI'].includes(k));
  if(low?!basis.lowSide:!ids.every(k=>['memInPI','memOutPI'].includes(k)))continue;
  if(ids.some(k=>!points[k]||points[k].range||points[k].workingBar!=null||
     Object.keys(r).some(f=>f.startsWith('pressureDuty_'+k+'_')&&text(r[f]))))continue;
  const span=designCoverage(low?'PI':'PIT',low?6:design);
  if(!span)continue;
  const basisText=low?'按准则袋滤段6 bar保护边界及压力表波动负荷初选，须核实滤器铭牌、入口静压及超压保护':
   '按项目最高设计压力覆盖膜组进出口，兼顾均压，不扣额定压降';
  const record={...span,preliminary:true,basis:basisText};
  e.costSpec=span.text;
  e.model=e.model.replace('量程待确认',span.text+'（初设）');
  (e.specSources??=[]).push(record);
  for(const k of ids)points[k].preliminaryRange=record;
  result.notes.push(ids.map(k=>points[k].label).join('及')+' '+span.text+'。'+basisText+'。工作压力、负压、峰值及精度另核。');
 }
}
function proposedCleaning(pipes,feed,q){
 if(pipes.some(p=>['membrane-in','loop-return'].includes(p.link)&&text(p.cipFlow)))return null;
 const headers=pipes.filter(p=>p.link==='membrane-in');
 const p=headers[0],d=p?.dutyReview?.production;
 if(headers.length!==1||!p.eligible||!p.graphPresent||!p.source||!positive(d?.innerDiameter)||
    d.limit!==4||!positive(feed)||!positive(q)||q<feed||Math.abs(d.flow-q)>1e-6)return null;
 const limit=Math.PI/4*(d.innerDiameter/1000)**2*4*3600;
 // Proposed adjustable recycle, not a measured cleaning flow. Check at zero
 // recycle and at the proposed per-shell circulation duty, not at pipe capacity.
 return q<=limit?{low:feed,high:q,limit}:null;
}

const pumps=[[0,'cost-3','cost-4','输料泵','feed-pump'],[1,'cost-19','cost-21','增压泵','booster__loopMix'],[3,'cost-27','cost-28','循环泵','membrane-in']];
export function applyDutySelection(entries,v,r,graph,pipes,pressureDuties={}){
 const result={version:2,engineeringApproved:false,powers:{},heads:{},checks:[],notes:[]};
 const temp=temperatureDuty(v);
 for(const entry of entries){
  if(!entry.partIds?.includes('memTT')||entry.inputDeclaration?.model||text(r.bom43Model)||entry.brand||/\d\s*(?:℃|°C)/i.test(entry.model))continue;
  if(!temp){result.notes.push('温度量程待确认，核对生产、清洗和热消毒温度范围。');continue;}
  entry.costSpec=temp.span;
  entry.model=temp.span+'（初设）；'+entry.model.replace('量程/安装接口','安装接口');
  (entry.specSources??=[]).push({...temp,preliminary:true});
  result.notes.push('温度传感器初设 '+temp.span+'。'+temp.source);
 }
 if(graph?.decision?.mode!=='batch-one-loop'||graph.decision.cipPump!=='shared-feed'||v.C9!=='停机 CIP')return result;
 const feed=num(r.cipFlow),loop=closedCipCircuit(graph)?loopCleaningFlow(pipes,feed):null,design=num(v.F14);
 const basis=initialBasis(entries,r,design,graph);
 initialRanges(entries,r,design,basis,pressureDuties,result);
 const common={bar:design,density:num(r.density)};
 if(basis)result.notes.push('初设按'+(positive(r.density)?'项目密度':'清水当量')+'折算。按准则第6页与案例核算，现场高差、管损、介质和保护条件须复核。');
 for(const [i,key,driveKey,label,link] of pumps){
  const entry=entries.find(e=>e.key===key),drive=entries.find(e=>e.key===driveKey);
  if(!entry||entry.configuration==='excluded'||entry.quantity!==1)continue;
  const k='pump'+i,q=num(r[k+'Flow']);
  let h=num(r[k+'Head']);
  if(text(r[k+'Power'])||entry.power||entry.inputDeclaration?.model)continue;
  if(i===1&&(graph.decision.budget?.seriesBooster||num(r.pump2Count)>0))continue;
  // Size the single booster for the documented design point only. This
  // estimate must never enter the pressure instruments' operating envelope.
  if(i===1&&!text(r.pump1Head)&&num(r.pump1Count)===1&&num(r.pump2Count)===0&&
     positive(r.density)&&positive(r.pump0Head)&&positive(r.pump3Head)&&design>0){
   const explicit=text(r.casePumpPressure);
   const pressure=explicit?(text(r.casePumpPressureSource)?num(explicit):null):design;
   const head=pressure*100000/(num(r.density)*9.80665)-num(r.pump0Head)-num(r.pump3Head);
   if(pressure>0&&pressure<=design&&head>0){
    h=Math.ceil(head*10)/10;
    result.heads.pump1Head=String(h);
    result.notes.push('单台增压泵设计扬程 '+h+' m，按'+pressure+' bar和项目密度折算后扣除输料、循环扬程，仅供泵初选。');
   }
  }
  let proposal=null;
  if(basis?.lowSide&&!text(r[k+'Head'])&&!h){
   if(i===0){
    h=basis.feed[1];
    proposal='袋滤共用输料泵按准则30至50 m上端核算，安装位置及吸入条件待核。';
   }
   if(i===1&&!text(r.casePumpPressure)&&num(r.pump1Count)===1&&num(r.pump2Count)===0&&positive(r.pump3Head)){
    const range=[...basis.feed].reverse().map(x=>Math.ceil((design/basis.perM-x-num(r.pump3Head))*10)/10);
    if(range[0]>0){
     h=range[1];
     proposal='增压泵按设计压力折算，扣输料与循环扬程，需求'+range.join('至')+' m，按上端筛选。各泵需联调限压。';
    }
   }
  }
  const duties=[{mode:'生产',q,h}];
  if(i===0) duties.push({mode:'清洗',q:feed,h:num(r.cipFeedHead)});
  if(i===3){
   const target=basis&&!loop?proposedCleaning(pipes,feed,q):null;
   if(target)proposal='初设清洗供液'+feed+'，调节内回流0至'+Number((q-feed).toFixed(2))+'，总管按'+feed+'至'+q+' m³/h核泵。上端按生产错流目标拟定，4 m/s限流'+target.limit.toFixed(1)+'。须核实清洗错流和调节能力。';
   duties.push({mode:'清洗',q:target?.high??loop,h:num(r.cipLoopHead),...(target?{fromQ:feed,proposed:true}:{})});
  }
  if(proposal)result.notes.push(proposal);
  const adjacent=i===0?['suction__feedPump',link]:i===1?['booster-in',link]:['loopMix__loopPump',link];
  const ratings=pipes.filter(p=>adjacent.includes(p.link)).map(p=>Number(/^PN(\d+(?:\.\d+)?)$/i.exec(text(p.pressure))?.[1]));
  const bar=design>0?Math.max(design,...ratings):null;
  const args={...common,bar,model:r[k+'Model'],brand:r[k+'Brand'],connection:r[k+'Connection'],duties};
  const issues=[];
  if(!positive(bar))issues.push('设计承压');
  if(text(r.density)&&!positive(r.density))issues.push('介质密度');
  if(i===1&&text(r.casePumpPressure)&&(!positive(r.casePumpPressure)||num(r.casePumpPressure)>design))issues.push('增压工况压力与设计上限');
  if(i===3&&positive(loop)&&positive(feed)&&loop<feed)issues.push('清洗回流平衡');
  for(const d of duties){
   if(!positive(d.q))issues.push(d.mode+'流量');
   if(!positive(d.h))issues.push(d.mode+'扬程');
  }
  if(i===3&&positive(r.cipLoopHead)&&num(r.cipLoopHead)<30)issues.push('清洗扬程低于准则30 m');
  if(i===0&&positive(r.cipFeedHead)&&num(r.cipFeedHead)<30)issues.push('清洗供液扬程低于30 m');
  const checkFilter=i===0&&!!proposal;
  const candidates=issues.length?[]:screenDuties({...args,checkFilter});
  let match=candidates[0];
  if(checkFilter&&match){
   // A differential above the filter ceiling already fails at zero suction.
   // A passing curve still requires the actual inlet pressure and protection.
   const factor=Math.max(basis.perM,9.80665/100);
   const limit=p=>6-Math.max(p.shutoff,...p.points.map(d=>d.available))*factor;
   match=candidates.find(p=>positive(p.shutoff)&&limit(p)>=0);
   if(!match)issues.push('输料泵关死扬程与袋滤段6 bar保护边界');
   else result.notes.push('输料泵核算曲线关死扬程'+match.shutoff+' m。按6 bar上限，所核工况入口余量约'+limit(match).toFixed(2)+' bar。须另核全曲线、入口静压、滤器实际耐压与超压保护。');
  }
  if(i===3&&match&&positive(h)){
   const factor=(num(r.density)||1000)*9.80665/100000;
   const inlet=design-h*factor;
   // Screen the possible high inlet plus shutoff, independently of motor duty.
   const blocked=p=>positive(p.shutoff)?inlet+p.shutoff*factor>p.bar:design>=p.bar;
   match=candidates.find(p=>!blocked(p));
   if(!match){
    const p=candidates[0];
    issues.push('循环泵入口叠压及关死保护');
    result.notes.push('循环泵水力预算'+p.kw+' kW，联动变频器暂缓。'+(positive(p.shutoff)?
     '设计点入口估计'+inlet.toFixed(2)+' bar，叠加关死扬程后约'+(inlet+p.shutoff*factor).toFixed(2)+' bar，超过泵额定'+p.bar+' bar。':'缺关死压力余量依据。'));
   }
  }
  const check={index:i,duties,bar,issues,proposal,match:match||null};
  result.checks.push(check);
  if(!match){
   if(!issues.length)issues.push('当前手册无同时满足流量、扬程和承压的匹配项');
   result.notes.push(label+'及变频器功率待确认。需核对'+issues.join('、')+'。');
   if(i===0&&positive(feed)&&positive(r.cipFeedHead)){
    const clean=screenDuties({...args,duties:[duties[1]]})[0];
    if(clean)result.notes.push('输料泵仅清洗点可匹配 '+clean.kw+' kW 档，生产工况仍需独立满足，未定配用功率。');
   }
   if(i===3&&!loop&&!proposal)result.notes.push('清洗循环量需膜组入口总流量，或清洗供液量加内回流量。不得沿用生产流量。');
   if(i===1&&!h&&design>0&&positive(r.pump3Head)&&!positive(r.pump0Head)&&q>0){
    const bounds=[50,30].map(head=>10*design-head-num(r.pump3Head));
    if(bounds[0]>0){
     const example=screenDuties({...args,duties:[{q,h:bounds[1]}]})[0];
     result.notes.push('仅作增压段校核。若输料扬程30至50 m，按约10 m/bar，增压扬程约'+bounds.join('至')+' m。'+
      (example?'上端工况查表有'+example.kw+' kW档。':'当前筛选未找到覆盖上端的单泵，需核高压泵或分级。')+'未作为项目选型。');
    }
   }
   continue;
  }
  const spec=motorPowerSpec(match.kw);
  result.powers[k+'Power']=String(match.kw);
  for(const item of [entry,drive]){
   if(!item||item.configuration==='excluded'||item!==entry&&(text(r['bom'+driveKey.slice(5)+'Model'])||item.inputDeclaration?.model))continue;
   item.model=item.costSpec=spec;
   if(item===entry)item.power=match.kw;
   (item.specSources??=[]).push({...match,proposal,preliminary:true,scope:item===entry?'手册工况初选':'按对应电机同档预算，电流和降额待核'});
  }
  result.notes.push(label+'初选 '+spec+'，按'+match.source+'，核对介质、材质、变频工作区、入口及关死压力。变频器按电机同档预算，额定电流及降额待核。');
 }
 return result;
}
