import {pumpNames} from '../shared/membrane-equipment.mjs';
import {pumpLoadEstimate} from '../shared/membrane-pump-rules.mjs';
// Reuse the existing electrical worksheet and its styles; never add a sheet.
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
const num=x=>typeof x==='string'&&x.trim()!==''&&Number.isFinite(Number(x))?Number(x):null;
export function projectElectrical(xml,state,ledger,nodeType,wrapStyle){
 const names=pumpNames;
 const declaredRows=[3,19,20,27];
 const declared=index=>ledger.entries.find(e=>e.declaredDesign&&(e.pumpIndex===index||e.legacyRow===declaredRows[index]&&e.legacyRow!=null));
 const pumps=names.map((name,index)=>({name:index===7&&declared(index)?.name||name,index,parts:ledger.parts.filter(p=>p.type==='PK'&&p.pumpIndex===index)})).filter(p=>p.parts.length||declared(p.index));
 const templates=new Map([...xml.matchAll(/<row\b([^>]*\br="(\d+)"[^>]*)>([\s\S]*?)<\/row>/g)].map(m=>[+m[2],m]));
 function row(number,source,values){const template=templates.get(source);if(!template)throw Error('电气表模板行缺失');const attrs=template[1].replace(/\br="\d+"/,'r="'+number+'"');return '<row'+attrs+'>'+[...template[3].matchAll(/<c\b([^>]*\br="([A-Z]+)\d+"[^>]*?)(?:\s*\/>|>[\s\S]*?<\/c>)/g)].map(m=>{const col=m[2],v=values[col],a=m[1].replace(/\br="[A-Z]+\d+"/,'r="'+col+number+'"').replace(/\s+t="[^"]*"/g,'');return '<c'+a+(typeof v==='string'?' t="inlineStr"':'')+'>'+(v==null?'':typeof v==='object'?'<f>'+esc(v.f)+'</f>':typeof v==='number'?'<v>'+v+'</v>':'<is><t>'+esc(v)+'</t></is>')+'</c>';}).join('')+'</row>';}
 const count=Math.max(pumps.length,1),summary=5+count,grand=summary+1,energy=summary+2,footer=summary+3,rows=[];
 for(let i=0;i<count;i++){
  const r=i+5,p=pumps[i],idx=p?.index,run=declared(idx)?.pumpDuty?.conflict?null:idx===3?num(state.groupsA):idx===4?num(state.groupsB):num(state['pump'+idx+'Count']);
  // A declared group count must agree with the actual same-ledger pump entities.
  if(p?.parts.length&&run!==null&&run!==p.parts.length)throw Error('电气运行数量与项目泵明细不一致：'+p.name);
  const guard=(deps,f)=>({f:`IF(COUNT(${deps.join(',')})=${deps.length},${f},"")`});
  rows.push(row(r,i===0?5:6,{A:i===0?nodeType:'',B:p?.name||'泵配置待确认',C:p?num(state['pump'+idx+'Power']):null,D:p?run:null,E:p?num(state['pump'+idx+'Standby']):null,F:guard(['C'+r,'D'+r,'E'+r],`C${r}*(D${r}+E${r})`),G:guard(['C'+r,'D'+r,'L'+r],`C${r}*D${r}*L${r}`),K:p?num(state['pump'+idx+'Hours']):null,L:p?pumpLoadEstimate(idx,state['pump'+idx+'Load']).value:null,M:guard(['G'+r,'K'+r],`G${r}*K${r}`),N:{f:`IF(AND(COUNT(M${r},'运行成本分析'!D3)=2,'运行成本分析'!D3>0),M${r}/'运行成本分析'!D3,"")`}}));
 }
 const totals={};for(const c of ['D','E','F','G','M','N'])totals[c]={f:`IF(COUNT(${c}5:${c}${summary-1})=${count},SUM(${c}5:${c}${summary-1}),"")`};
 rows.push(row(summary,7,{B:'本项目泵工况小计',...totals}));
 rows.push(row(grand,8,{B:'合计',...Object.fromEntries(Object.keys(totals).map(c=>[c,{f:`IF(COUNT(${c}${summary})=1,${c}${summary},"")`}]))}));
 rows.push(row(energy,9,{K:'按确认日进水量计算，吨水能耗',M:{f:`IF(AND(COUNT(M${grand},'运行成本分析'!D3)=2,'运行成本分析'!D3>0),M${grand}/'运行成本分析'!D3,"")`}}));
 // Preserve the template footer text and style, changing only its row address.
 const tail=templates.get(10);if(tail)rows.push('<row'+tail[1].replace(/\br="10"/,'r="'+footer+'"')+'>'+tail[3].replace(/\br="([A-Z]+)10"/g,(_,c)=>'r="'+c+footer+'"')+'</row>');
 xml=xml.replace(/<row\b[^>]*\br="(?:[5-9]|10)"[^>]*>[\s\S]*?<\/row>/g,'').replace('</sheetData>',rows.join('')+'</sheetData>').replace(/<dimension\b[^>]*\/>/,'<dimension ref="A1:N'+footer+'"/>').replace(/ref="A5:A7"/,'ref="A5:A'+summary+'"').replace(/ref="K9:L9"/,'ref="K'+energy+':L'+energy+'"').replace(/ref="A10:J10"/,'ref="A'+footer+':J'+footer+'"');
 const cable=ledger.knownRules?.cables;
 if(cable){let next=footer+2;const added=[],merges=[],sourceRow=templates.get(5)[3];
  function line(values,title=false){const r=next++,groups=title?[['A','N']]:[['A','C'],['D','F'],['G','H'],['I','N']];for(const[a,b]of groups)merges.push(a+r+':'+b+r);
   const cells=Array.from({length:14},(_,i)=>String.fromCharCode(65+i)).map(c=>{const old=sourceRow.match(new RegExp('<c\\b([^>]*\\br="'+c+'5"[^>]*?)(?:\\s*\\/>|>[\\s\\S]*?<\\/c>)'))?.[1]||' r="'+c+r+'"',style=wrapStyle??old.match(/\bs="(\d+)"/)?.[1]??'0',v=values[c];return '<c r="'+c+r+'" s="'+style+'"'+(typeof v==='string'?' t="inlineStr"':'')+'>'+(v==null?'':typeof v==='number'?'<v>'+v+'</v>':'<is><t>'+esc(v)+'</t></is>')+'</c>';}).join('');
   added.push('<row r="'+r+'" ht="'+(title?28:34)+'" customHeight="1">'+cells+'</row>');
  }
  line({A:'常规电缆规则核对  根数按本项目回路计算，长度及电缆截面待确认'},true);
  line({A:'用途',D:'型号及芯数截面',G:'根数',I:'依据与待确认内容'});
  for(const r of cable.rows)line({A:r.name,D:r.model+' '+r.spec,G:r.quantity,I:r.quantity===null?'待确认：'+r.reason:r.quantity+' = '+r.devices+'个明确回路 × '+r.per+'根；'+r.reason});
  line({A:'主电缆及柜间电缆',I:'仅技术协议明确要求且柜数确认后核算；不套用1套或1根。'});
  line({A:'依据 '+cable.source+'；增加就地启动等控制点时，另核线路。'},true);
  xml=xml.replace('</sheetData>',added.join('')+'</sheetData>').replace(/<dimension\b[^>]*\/>/,'<dimension ref="A1:N'+(next-1)+'"/>').replace(/<mergeCells\b[^>]*>([\s\S]*?)<\/mergeCells>/,(_,old)=>'<mergeCells count="'+((old.match(/<mergeCell\b/g)||[]).length+merges.length)+'">'+old+merges.map(ref=>'<mergeCell ref="'+ref+'"/>').join('')+'</mergeCells>');
 }
 return {xml,summary,grand,energy,pumps:pumps.map(p=>({index:p.index,name:p.name,partIds:p.parts.map(x=>x.id)}))};
}
