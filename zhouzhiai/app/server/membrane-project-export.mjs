import {projectElectrical} from './membrane-project-electrical.mjs';
import {expandSharedFormulas} from './membrane-shared-formulas.mjs';
import {actualCostSheet,costWrapStyles} from './membrane-actual-cost-sheet.mjs';
import {writeProjectPackage} from './membrane-ledger-package.mjs';
const escape=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
const decode=s=>String(s).replace(/&(?:amp|lt|gt|quot|apos);/g,c=>({'&amp;':'&','&lt;':'<','&gt;':'>','&quot;':'"','&apos;':"'"}[c]));
export async function projectEquipmentProjection(zip,paths,draft,node,ledger,kind){
 const main=kind==='scale'?'规模计算表':'压力驱动膜开发建议书',cache=new Map(),refs=[];
 const read=async sheet=>{const path=paths.get(sheet);if(!path)return null;if(!cache.has(sheet))cache.set(sheet,expandSharedFormulas(await zip.file(path).async('string')));return cache.get(sheet);};
 async function cell(sheet,address,value,{formula,force=false}={}){let xml=await read(sheet);if(xml===null)return;const re=new RegExp('<c\\b([^>]*\\br="'+address+'"[^>]*?)(?:\\s*/>|>([\\s\\S]*?)<\\/c>)'),old=xml.match(re);if(old&&/<f(?:\s|>)/.test(old[2]||'')&&!force){refs.push([sheet,address]);return;}
  const attrs=(old?.[1]||' r="'+address+'"').replace(/\s+t="[^"]*"/g,''),body=formula?'<f>'+escape(formula)+'</f>':value===null||value===undefined||value===''?'':typeof value==='number'?'<v>'+value+'</v>':'<is><t xml:space="preserve">'+escape(value)+'</t></is>',next='<c'+attrs+(!formula&&typeof value==='string'&&value!==''?' t="inlineStr"':'')+'>'+body+'</c>';
  if(old)xml=xml.replace(re,next);else{const row=address.match(/\d+$/)[0],rp=new RegExp('(<row\\b[^>]*\\br="'+row+'"[^>]*>)([\\s\\S]*?)(<\\/row>)');if(!rp.test(xml))throw Error('项目明细导出缺少原表行：'+sheet+'!'+address);const col=r=>[...r.match(/^[A-Z]+/)[0]].reduce((n,c)=>n*26+c.charCodeAt(0)-64,0);xml=xml.replace(rp,(_,a,b,c)=>{const after=[...b.matchAll(/<c\b[^>]*\br="([A-Z]+\d+)"/g)].find(m=>col(m[1])>col(address));return a+(after?b.slice(0,after.index)+next+b.slice(after.index):b+next)+c;});}cache.set(sheet,xml);refs.push([sheet,address]);
 }
 async function append(sheet,row,styleRow=68){let xml=await read(sheet);const source=xml.match(new RegExp('<row\\b([^>]*\\br="'+styleRow+'"[^>]*)>([\\s\\S]*?)<\\/row>'));if(!source)throw Error('原表样式行缺失');const attrs=source[1].replace(/\br="\d+"/,'r="'+row+'"'),cells=[...source[2].matchAll(/<c\b([^>]*\br="([A-Z]+)\d+"[^>]*)(?:\s*\/>|>[\s\S]*?<\/c>)/g)].map(m=>'<c'+m[1].replace(/\br="[A-Z]+\d+"/,'r="'+m[2]+row+'"').replace(/\s+t="[^"]*"/g,'')+'/>').join('');xml=xml.replace('</sheetData>','<row'+attrs+'>'+cells+'</row></sheetData>');cache.set(sheet,xml);}
 const mainXml=await read(main),strings=zip.file('xl/sharedStrings.xml')?[...(await zip.file('xl/sharedStrings.xml').async('string')).matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)].map(m=>decode([...m[1].matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map(m=>m[1]).join(''))):[];
 // Clear specific old-project notes, not labels, approved material references or rules.
 for(const m of mainXml.matchAll(/<c\b([^>]*\br="([A-Z]+\d+)"[^>]*?)(?:\s*\/>|>([\s\S]*?)<\/c>)/g)){const body=m[3]||'';const val=/\bt="s"/.test(m[1])?strings[Number(body.match(/<v>(\d+)<\/v>/)?.[1])]:decode([...body.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map(m=>m[1]).join(''));if(/按照以往|9小时1次|输料泵后补水|砂滤反洗流量100|分段\s*5-3/.test(val||''))await cell(main,m[2],'');}
 await cell(main,'B36',ledger.design.tankRole==='cip'?'CIP清洗罐容积/数量':'缓冲罐/清洗罐容积/数量');
 if(kind==='proposal'){
  // Constant arithmetic (329/60, 25*60/1000) and 5.14 in the source
  // are sample experiment values, not reusable project design rules.
  const originalAt=address=>decode(cache.get(main).match(new RegExp('<c\\b[^>]*\\br="'+address+'"[^>]*>([\\s\\S]*?)<\\/c>'))?.[1]?.match(/<f\b[^>]*>([\s\S]*?)<\/f>/)?.[1]||'');
  for(const [address,key]of [['C21','labHours'],['F21','labFlow'],['C24','labConcentrate'],['C27','labFiltrate'],['C28','labFlux']]){const value=num(draft.values[key]),original=originalAt(address);if(value!==null)await cell(main,address,value,{force:true});else if(['C21','F21'].includes(address)&&original)await cell(main,address,null,{formula:`IF(0,${original},"")`,force:true});}
  // These source formulas are already broken (#REF!), not engineering rules.
  // Restore the established point-input mapping; absent experimental inputs stay blank.
  for(let i=0;i<6;i++)for(const [j,col]of [[1,'F'],[2,'G']]){const address=col+(24+i);if(originalAt(address).includes('#REF!'))await cell(main,address,num(draft.points[i]?.[j]),{force:true});}
  await cell(main,'C23',null,{force:true});
  for(const [address,deps,positive]of [['C24',['C22','C23'],['C23']],['C26',['C25','C24'],['C24']],['C27',['C22','C25','C24'],[]],['C28',['C27','C21','C20','C19'],['C21','C20','C19']],['C29',['C22','C19','C20'],['C19','C20']]]){const original=originalAt(address);if(original)await cell(main,address,null,{formula:`IF(AND(COUNT(${deps.join(',')})=${deps.length}${positive.length?','+positive.map(x=>x+'>0').join(','):''}),IFERROR(${original},""),"")`,force:true});}
 }
 if(kind==='scale'){
  // Candidate pipe sizes are reference options, never a project takeoff.
  for(const a of ['M97','J98'])await cell(main,a,null,{force:true});
  for(let row=100;row<=107;row++){
   for(const col of ['L','M','N','O','P','Q','S']){const at=col+row,old=decode(cache.get(main).match(new RegExp('<c\\b[^>]*\\br="'+at+'"[^>]*>([\\s\\S]*?)<\\/c>'))?.[1]?.match(/<f\b[^>]*>([\s\S]*?)<\/f>/)?.[1]||'');await cell(main,at,null,{...(old?{formula:`IF(0,${old},"")`}:{}),force:true});}
   for(const col of ['I','K','R','T']){const at=col+row,old=decode(cache.get(main).match(new RegExp('<c\\b[^>]*\\br="'+at+'"[^>]*>([\\s\\S]*?)<\\/c>'))?.[1]?.match(/<f\b[^>]*>([\s\S]*?)<\/f>/)?.[1]||'');if(old)await cell(main,at,null,{formula:`IF(0,${old},"")`,force:true});}
  }

  // The source workbook's simulation references blank/incorrect addresses.
  // These fields are already manual, pending-confirmation inputs in step one.
  // Export their actual inputs, retaining the unambiguous mass-balance equations.
  const sim=node.review?.values||{};
  await cell(main,'O30','分组模拟（关联待核对）',{force:true});
  for(let i=0;i<3;i++){const row=34+i;for(const[col,key]of [['S','simArea'],['W','simRatio'],['X','simInstant'],['Z','simDiscounted']])await cell(main,col+row,num(sim[key+i]),{force:true});
   if(i===0){await cell(main,'R'+row,num(sim.simFeed0),{force:true});await cell(main,'T'+row,num(sim.simFlux0),{force:true});}
   else{await cell(main,'AA'+row,num(sim['simWater'+i]),{force:true});await cell(main,'R'+row,null,{formula:`IF(COUNT(V${row-1},AA${row})=2,V${row-1}+AA${row},"")`,force:true});await cell(main,'T'+row,null,{formula:`IF(COUNT(Z${row})=1,Z${row},"")`,force:true});}
   await cell(main,'U'+row,null,{formula:`IF(COUNT(T${row},S${row})=2,T${row}*S${row}/1000,"")`,force:true});await cell(main,'V'+row,null,{formula:`IF(COUNT(R${row},U${row})=2,R${row}-U${row},"")`,force:true});
  }
  const wrapStyles=await costWrapStyles(zip);cache.set('成本核算表',actualCostSheet(await read('成本核算表'),ledger,wrapStyles));
  const state=node.review?.values||{};
  for(let i=0;i<9;i++)await cell(main,'P'+(54+i),state['pump'+i+'Brand']?.trim()||'',{force:true});
  // Replace stale example flows and rates with the same project's selected basis.
  const pipeRules=ledger.knownRules.pipes,pipeFlow=(col)=>pipeRules.rows.find(r=>r.column===col)?.flow??null;
  const pumpFlow=(index,key)=>{const parallel=num(state['pipe'+key+'Parallel']),running=index===3?num(state.groupsA):index===4?num(state.groupsB):num(state['pump'+index+'Count']),count=parallel!==null?parallel:running===1?1:running===0?0:null;return count===null?null:count===0?'0':`IF(COUNT(K${54+index})=1,K${54+index}*${count},"")`;};
  for(const[col,index,key]of [['J',0,'Feed'],['L',3,'LoopA'],['M',4,'LoopB']]){const formula=pumpFlow(index,key);await cell(main,col+'71',null,{...(formula&&pipeFlow(col)!==null?{formula}:{}),force:true});}
  const permeate=node.review?.values?.designBasis==='回收率'?`IF(AND(COUNT(C39,C41,C40)=3,C40>0),C39*C41/100/C40,"")`:node.review?.values?.designBasis==='浓缩倍率'&&num(node.values.concentrationFactor)>=1?`IF(AND(COUNT(C39,C44,C40)=3,C40>0),(C39-C39/${num(node.values.concentrationFactor)}+C44)/C40,"")`:null;
  await cell(main,'K71',null,{...(permeate?{formula:permeate}:{}),force:true});
  for(const[col,formula]of [['N','IF(AND(COUNT(C44,C40)=2,C40>0),C44/C40,"")'],['O','IF(COUNT(J71,K71)=2,J71-K71,"")'],['R','IF(COUNT(P71,Q71)=2,P71-Q71,"")']])await cell(main,col+'71',null,{formula,force:true});
  await cell(main,'P71',pipeFlow('P'),{force:true});await cell(main,'Q71',pipeFlow('Q'),{force:true});
  // All nine existing velocity columns remain formulas, with missing flow blank.
  for(const r of pipeRules.rows)for(const size of r.options){const row=Number(size.sourceRef.match(/\d+$/)[0]),at=r.column+row;await cell(main,at,null,{formula:`IF(COUNT(${r.column}$71)=1,${r.column}$71/3600*10^6/(3.14/4*(${size.outerDiameter}-${size.wall}*2)^2),"")`,force:true});}
  // Old DN/PN entries and the 15LMH cleaning value were examples, not selection.
  for(const col of ['J','K','L','M','N','O','P','Q','R'])for(const row of [91,92])await cell(main,col+row,null,{force:true});await cell(main,'J93',null,{force:true});
  for(const[col,key]of [['J','Feed'],['L','LoopA'],['M','LoopB'],['N','Makeup'],['P','Cleaning']])for(const[row,suffix]of [[91,'DN'],[92,'PN']])await cell(main,col+row,num(state['pipe'+key+suffix]),{force:true});
  await cell(main,'J50',pipeFlow('P'),{force:true});
  const electrical=projectElectrical(await read('电气功率表'),state,ledger,node.type,wrapStyles[105]);
  cache.set('电气功率表',electrical.xml);
  for(const a of ['D11','D15','D16','D23','D24','D30','D33','D36','D38','D40'])await cell('运行成本分析',a,null,{force:true});
  await cell('运行成本分析','D3',num(state.dailyFeedVolume),{force:true});await cell('运行成本分析','D6',num(state.annualDays),{force:true});await cell('运行成本分析','D12',num(state.electricityPrice),{force:true});
  const membrane=ledger.entries.find(e=>e.key==='cost-29');
  await cell('运行成本分析','D15',membrane?.priceSource?.trim()?membrane.unitPrice:null,{force:true});
  const electricalRef=col=>"'电气功率表'!"+col+electrical.summary;
  const runtimeFormula=address=>decode(cache.get('运行成本分析').match(new RegExp('<c\\b[^>]*\\br="'+address+'"[^>]*>([\\s\\S]*?)<\\/c>'))?.[1]?.match(/<f\b[^>]*>([\s\S]*?)<\/f>/)?.[1]||'');
  for(const a of ['D4','D18','D19','D29','D43']){const original=runtimeFormula(a);if(original)await cell('运行成本分析',a,null,{formula:`IF(0,${original},"")`,force:true});}
  for(const[a,dependencies]of Object.entries({D7:["'规模计算表'!F34"],D8:[electricalRef('D')],D9:[electricalRef('F')],D10:[electricalRef('G')],D14:["'规模计算表'!J39"],D17:['D14','D15','D16'],D28:['D18','D23','D19','D24','D6'],D31:['D29','D30','D6'],D34:['D32','D33','D6'],D35:['D28','D31','D34'],D39:['D36','D37','D38'],D41:['D13','D17','D35','D40','D39'],D42:['D41','D6','D3'],D48:['D3'],D49:['D4'],D50:['D6'],D51:['D13'],D52:['D17'],D53:['D35'],D54:['D41'],D55:['D42'],D56:['D43']})){
   const original=['D8','D9','D10'].includes(a)?dependencies[0]:runtimeFormula(a)||(['D55','D56'].includes(a)?dependencies[0]:'');if(original)await cell('运行成本分析',a,null,{formula:`IF(COUNT(${dependencies.join(',')})=${dependencies.length},IFERROR(${original},""),"")`,force:true});
  }
  await cell('运行成本分析','D13',null,{formula:`IF(COUNT(${electricalRef('M')},D6,D12)=3,${electricalRef('M')}*D6*D12,"")`,force:true});
  await cell('运行成本分析','D47',null,{formula:'IF(D2<>"",D2,"")',force:true});
  for(const[a,label]of Object.entries({C18:'清洗剂1（待确认）',C19:'清洗剂2（待确认）',C23:'清洗剂1单价',C24:'清洗剂2单价',C29:'清洗水耗（待确认）',F28:'频率待确认',F29:'频率待确认'}))await cell('运行成本分析',a,label,{force:true});
 }
 // Only hide invalid/absent-input display, retaining original equations inside IFERROR.
 for(const[sheet,xml]of cache){let out=xml.replace(/<c\b[^>]*>[\s\S]*?<\/c>/g,c=>{const at=c.match(/\br="([A-Z]+\d+)"/)?.[1]||'',col=at.replace(/\d/g,'');const guarded=at==='F37'||decode(c).includes('#REF!')||sheet===main&&col.length===1&&col>='Q'&&/\//.test(c.match(/<f[^>]*>([\s\S]*?)<\/f>/)?.[1]||'')||sheet==='运行成本分析';if(!guarded)return c;return c.replace(/<f([^>]*)>([\s\S]*?)<\/f>/g,(all,attrs,f)=>/^(?:IF|ROUNDUP|SUM)\(/.test(decode(f))||/\bt="shared"/.test(attrs)?all:`<f${attrs}>IFERROR(${f},&quot;&quot;)</f>`);});cache.set(sheet,out);zip.file(paths.get(sheet),out);}
 for(const[sheet,path]of paths){if(sheet==='标准壁厚表')continue;const xml=await zip.file(path).async('string');for(const c of xml.matchAll(/<c\b[^>]*\br="([A-Z]+\d+)"[^>]*(?:\/>|>[\s\S]*?<\/c>)/g))refs.push([sheet,c[1]]);}
 const unique=[...new Map(refs.map(r=>[r.join('!'),r])).values()];await writeProjectPackage(zip,ledger,unique);return ledger;
}
function num(x){return typeof x==='string'&&x.trim()!==''&&Number.isFinite(Number(x))?Number(x):null;}
