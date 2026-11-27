import {otherEquipmentCatalog} from '../shared/membrane-bom.mjs';
import {equipmentLedger,pipeKinds} from '../shared/membrane-equipment.mjs';
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
const quoted=s=>'"'+String(s).replaceAll('"','""')+'"';
const ref=(sheet,c)=>`'${sheet}'!${c}`;
const link=r=>`IF(${r}="","",${r})`;
export function writeCell(xml,cell,{formula,value}={}){
 const re=new RegExp('<c\\b([^>]*\\br="'+cell+'"[^>]*?)\\s*\\/>|<c\\b([^>]*\\br="'+cell+'"[^>]*?)>([\\s\\S]*?)<\\/c>');const old=xml.match(re);
 const attrs=(old?.[1]||old?.[2]||' r="'+cell+'"').replace(/\s+t="[^"]*"/g,'');
 const body=formula?'<f>'+esc(formula)+'</f>':value===null||value===undefined||value===''?'':typeof value==='number'?'<v>'+value+'</v>':'<is><t xml:space="preserve">'+esc(value)+'</t></is>';
 const next='<c'+attrs+(!formula&&typeof value==='string'&&value!==''?' t="inlineStr"':'')+'>'+body+'</c>';
 if(old)return xml.replace(re,()=>next);
 const row=cell.match(/\d+$/)[0],pattern=new RegExp('(<row\\b[^>]*\\br="'+row+'"[^>]*>)([\\s\\S]*?)(<\\/row>)');
 const col=c=>[...c.match(/^[A-Z]+/)[0]].reduce((n,c)=>n*26+c.charCodeAt(0)-64,0);
 if(!pattern.test(xml))throw Error('原表缺少联动位置：'+cell);
 return xml.replace(pattern,(_,a,b,e)=>{const first=[...b.matchAll(/<c\b[^>]*\br="([A-Z]+\d+)"/g)].find(m=>col(m[1])>col(cell));return a+(first?b.slice(0,first.index)+next+b.slice(first.index):b+next)+e;});
}
export async function appendSheet(zip,name,rows,widths){
 let workbook=await zip.file('xl/workbook.xml').async('string'),rels=await zip.file('xl/_rels/workbook.xml.rels').async('string');if(workbook.includes('name="'+name+'"'))throw Error('模板存在同名联动页');
 const id=Math.max(...[...workbook.matchAll(/\bsheetId="(\d+)"/g)].map(m=>Number(m[1])))+1,rid='rId'+(Math.max(...[...rels.matchAll(/\bId="rId(\d+)"/g)].map(m=>Number(m[1])))+1),file='xl/worksheets/sheet'+(Math.max(...Object.keys(zip.files).map(p=>Number(p.match(/^xl\/worksheets\/sheet(\d+)\.xml$/)?.[1]||0)))+1)+'.xml';
 const letter=i=>{let s='';for(i++;i;i=Math.floor((i-1)/26))s=String.fromCharCode(65+(i-1)%26)+s;return s;};
 const cell=(i,r,v)=>{const at=letter(i)+r;if(v&&typeof v==='object'&&v.formula)return `<c r="${at}"><f>${esc(v.formula)}</f></c>`;if(v===null||v===undefined||v==='')return `<c r="${at}"/>`;return typeof v==='number'?`<c r="${at}"><v>${v}</v></c>`:`<c r="${at}" t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`;};
 zip.file(file,`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0" showGridLines="0"><pane ySplit="4" topLeftCell="A5" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${widths.map((w,i)=>`<col min="${i+1}" max="${i+1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${rows.map((r,i)=>`<row r="${i+1}" ht="26" customHeight="1">${r.map((v,c)=>cell(c,i+1,v)).join('')}</row>`).join('')}</sheetData><pageMargins left="0.3" right="0.3" top="0.5" bottom="0.5" header="0.2" footer="0.2"/><pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/></worksheet>`);
 workbook=workbook.replace('</sheets>',`<sheet name="${name}" sheetId="${id}" r:id="${rid}"/></sheets>`);rels=rels.replace('</Relationships>',`<Relationship Id="${rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="${file.slice(3)}"/></Relationships>`);zip.file('xl/workbook.xml',workbook);zip.file('xl/_rels/workbook.xml.rels',rels);
 const types=await zip.file('[Content_Types].xml').async('string');zip.file('[Content_Types].xml',types.replace('</Types>','<Override PartName="/'+file+'" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>'));return file;
}
export async function addEquipmentSheets(zip,paths,draft,node,kind){
 const state=node?.review?.values||{},values={...draft.values,...node.values},notes={...draft.notes,...node.notes},ledger=equipmentLedger(values,notes,state,node.id),main=kind==='scale'?'规模计算表':'压力驱动膜开发建议书',m=cell=>ref(main,cell),e=cell=>ref('设备明细',cell);
 const f=formula=>({formula}),calc=(rs,expr,extra=[])=>f(`IF(AND(COUNT(${rs.join(',')})=${rs.length},${extra.join(',')||'TRUE'}),${expr},"")`);
 const rows=[['舟知泵设备明细'],['每行数量按每台装置计；本节点合计另乘节点台数。备用设备只计装机及采购，不计本工况电耗。'],['型号和曲线需实际选型；空白不按0，单价无依据不计确认成本。'],['设备ID','设备','型号','单泵流量','扬程m','功率kW','材质','运行数量','备用数量','安装数量','电耗系数0–1','日运行时长h/d','品牌','确认单价元','单价依据及版本','选型依据及版本','安装功率kW','运行铭牌kW','运行负荷kW','本工况kWh/d','泵设备成本元','本节点数量','本节点装机kW','本节点泵成本元']];
 for(const r of ledger.rows){const i=r.index,n=i+5,H='H'+n,I='I'+n,J='J'+n,F='F'+n,K='K'+n,L='L'+n,N='N'+n,O='O'+n,Q='Q'+n,R='R'+n,S='S'+n,T='T'+n,U='U'+n;
  const run=kind==='scale'&&i===3?f(link(m('K45'))):kind==='scale'&&i===4?f(link(m('M45'))):r.running;
  const installed=calc([H,I],`${H}+${I}`,[`${H}>=0`,`${I}>=0`,`MOD(${H},1)=0`,`MOD(${I},1)=0`]);
  const power=calc([J],`IF(${J}=0,0,IF(AND(COUNT(${F})=1,${F}>0),${F}*${J},""))`);
  const runningPower=calc([H],`IF(${H}=0,0,IF(AND(COUNT(${F})=1,${F}>0),${F}*${H},""))`);
  const load=calc([H],`IF(${H}=0,0,IF(AND(COUNT(${R},${K})=2,${K}>=0,${K}<=1),${R}*${K},""))`);
  const energy=calc([H],`IF(${H}=0,0,IF(AND(COUNT(${S},${L})=2,${L}>=0,${L}<=24),${S}*${L},""))`);
  const amount=calc([J],`IF(${J}=0,0,IF(AND(COUNT(${N})=1,${N}>=0,${O}<>"",C${n}<>"",G${n}<>"",P${n}<>""),${J}*${N},""))`);
  rows.push([r.id,r.name,r.model,r.flow,r.head,r.power,i<5&&values.F19?f(link(m('F48'))):r.material,run,r.standby,installed,r.load,r.hours,r.brand,r.price,r.priceSource,r.source,power,runningPower,load,energy,amount,calc([J,'$B$18'],`${J}*$B$18`,['$B$18>0','MOD($B$18,1)=0']),calc([Q,'$B$18'],`${Q}*$B$18`,['$B$18>0','MOD($B$18,1)=0']),calc([U,'$B$18'],`${U}*$B$18`,['$B$18>0','MOD($B$18,1)=0'])]);
 }
 rows.push([],[],Array.from({length:24},(_,i)=>i===0?'全设备合计':[7,8,9,16,17,18,19,20,21,22,23].includes(i)?f(`IF(COUNT(${String.fromCharCode(65+i)}5:${String.fromCharCode(65+i)}13)=9,SUM(${String.fromCharCode(65+i)}5:${String.fromCharCode(65+i)}13),"")`):null),[],['本节点台数',f(link(m('F34')))],['确认年运行天数',ledger.annualDays],['确认电价元/kWh',ledger.electricityPrice],['每台装置年电费',calc(['T16','B19','B20'],'T16*B19*B20',['B19>0','B19<=366','B20>=0'])],['确认日进料量m³/d',ledger.dailyFeedVolume,'确认日产量m³/d',ledger.dailyProductVolume],['管路流量跟随选用泵；实际口径及压力等级手填。透析/浓缩待确认规则保持原表。'],['管路','泵索引','本管同时运行泵数','设计流量m³/h','实际口径DN','实际压力PN','泵扬程m','泵材质']);
 for(const [j,p]of ledger.pipes.entries()){const n=j+25,pump=p.pump+5,H='H'+pump,D='D'+pump,C='C'+n;const units=state['pipe'+p.key+'Parallel']?.trim()?p.parallel:f(`IF(COUNT(${H})=1,IF(${H}=1,1,IF(${H}=0,0,"")),"")`);
  rows.push([p.name,p.pump,units,calc([C,H],`IF(${C}=0,0,IF(AND(COUNT(${D})=1,${D}>=0),${D}*${C},""))`,[`${C}>=0`,`${C}<=${H}`,`MOD(${C},1)=0`]),p.dn,p.pn,f(link('E'+pump)),f(link('G'+pump))]);
 }
 await appendSheet(zip,'设备明细',rows,[54,32,26,18,14,14,18,14,14,14,16,16,20,20,42,42,20,20,20,20,20,18,20,24]);
 const costRows=[['设备明细成本联动'],['本页仅计算已登记设备，不代表整机报价。单价须有来源，空白不按0。'],['每台装置成本与本节点合计分列；节点台数为本次导出节点的台数。'],['设备','型号','材质','品牌','安装数量/台装置','确认单价元','单价依据及版本','每台装置成本元','本节点数量','本节点成本元']];
 for(let i=0;i<9;i++){const r=i+5;costRows.push(['B','C','G','M','J','N','O','U','V','X'].map(c=>f(link(e(c+r)))));}
 costRows.push([],[],['合计',null,null,null,null,null,null,f(link(e('U16'))),f(link(e('V16'))),f(link(e('X16')))]);await appendSheet(zip,'设备成本',costRows,[54,32,20,24,22,20,64,24,22,26]);
 const other=ledger.other,otherRows=[['舟知其他设备明细v1'],['原成本核算表参考明细保留；配置、数量和单价须按项目确认。不配置也需填写依据。'],['每行数量按每台装置计；本节点金额另乘台数。待核对不按0。不含未登记费用、税费、利润。'],['明细标识','所属模块','设备','规格型号','材质','确认数量','单位','品牌','确认单价元','单价依据及版本','数量及选型依据','配置确认','每台成本元','本节点数量','本节点成本元','本节点台数','模板参考数量','模板参考规格','模板参考材质','模板参考品牌']];
 for(const [i,r]of other.rows.entries()){
  const n=i+5,F='F'+n,I='I'+n,L='L'+n,K='K'+n,J='J'+n,P='P'+n;
  const configured=`AND(${L}="配置",${K}<>"",COUNT(${F})=1,${F}>0,MOD(${F},1)=0)`,excluded=`AND(${L}="不配置",${K}<>"")`;
  otherRows.push([r.key,r.group,r.name,r.model,r.material,typeof state[r.key+'Count']==='string'&&state[r.key+'Count'].trim()!==''&&Number.isSafeInteger(Number(state[r.key+'Count']))&&Number(state[r.key+'Count'])>=0?Number(state[r.key+'Count']):null,r.unit,r.brand,r.price,r.priceSource,r.source,r.status||'待核对',f(`IF(${excluded},0,IF(AND(${configured},COUNT(${I})=1,${I}>=0,${J}<>"",D${n}<>"",E${n}<>"",H${n}<>""),${F}*${I},""))`),f(`IF(AND(COUNT(${P})=1,${P}>0,MOD(${P},1)=0),IF(${excluded},0,IF(${configured},${F}*${P},"")),"")`),calc(['M'+n,P],`M${n}*${P}`,[`${P}>0`,`MOD(${P},1)=0`]),f(link(m('F34'))),Number(r.referenceCount),otherEquipmentCatalog[i].model,otherEquipmentCatalog[i].material,otherEquipmentCatalog[i].brand]);
 }
 const end=otherRows.length,otherTotal=end+2;
 otherRows.push([],['其他设备明细合计',null,null,null,null,null,null,null,null,null,null,null,f(`IF(COUNT(M5:M${end})=${other.rows.length},SUM(M5:M${end}),"")`),null,f(`IF(COUNT(O5:O${end})=${other.rows.length},SUM(O5:O${end}),"")`)],['已确认部分金额（非完整预算）',null,null,null,null,null,null,null,null,null,null,null,f(`SUM(M5:M${end})`),null,f(`SUM(O5:O${end})`)]);
 await appendSheet(zip,'其他设备明细',otherRows,[18,24,28,30,20,18,12,26,20,42,46,18,22,20,24,18,20,30,22,26]);
 // Extend the existing equipment-cost projection. Pump subtotal positions stay stable.
 const wbxml=await zip.file('xl/workbook.xml').async('string'),relxml=await zip.file('xl/_rels/workbook.xml.rels').async('string');
 const rid=wbxml.match(/<sheet\b[^>]*name="设备成本"[^>]*r:id="([^"]+)"/)?.[1],target=[...relxml.matchAll(/<Relationship\b[^>]*\/>/g)].find(m=>m[0].includes('Id="'+rid+'"'))?.[0].match(/Target="([^"]+)"/)?.[1],costPath=target?'xl/'+target:undefined;
 if(!costPath)throw Error('缺少设备成本联动页');
 const o=c=>ref('其他设备明细',c);
 const extra=[[],['阀门、仪表及其他设备（按原表模块逐行列示）'],['所属模块/设备','规格型号','材质','品牌','确认安装数量/台装置','确认单价元','单价依据及版本','每台装置成本元','本节点数量','本节点成本元']];
 for(const [i,r]of other.rows.entries()){const n=i+5;extra.push([f(`${o('B'+n)}&" / "&${o('C'+n)}`),...['D','E','H'].map(c=>f(link(o(c+n)))),f(`IF(AND(${o('L'+n)}="不配置",${o('K'+n)}<>""),0,IF(AND(${o('L'+n)}="配置",COUNT(${o('F'+n)})=1,${o('F'+n)}>0,MOD(${o('F'+n)},1)=0),${o('F'+n)},""))`),...['I','J','M','N','O'].map(c=>f(link(o(c+n))))]);}
 const totalAt=16+extra.length+2;
 extra.push([],['其他设备完整明细小计',null,null,null,null,null,null,f(link(o('M'+otherTotal))),null,f(link(o('O'+otherTotal)))],['其他设备已确认部分（非完整预算）',null,null,null,null,null,null,f(link(o('M'+(otherTotal+1)))),null,f(link(o('O'+(otherTotal+1))))],['泵及其他设备完整明细合计',null,null,null,null,null,null,calc(['H16','H'+totalAt],`H16+H${totalAt}`),null,calc(['J16','J'+totalAt],`J16+J${totalAt}`)],['全部配置/排除和单价条件齐备后才显示完整明细合计；不能将已确认部分当整机报价。']);
 const letters='ABCDEFGHIJ';const xmlRows=extra.map((row,i)=>`<row r="${17+i}" ht="26" customHeight="1">${row.map((v,j)=>{const at=letters[j]+(17+i);return v&&typeof v==='object'?`<c r="${at}"><f>${esc(v.formula)}</f></c>`:v===null||v===undefined?`<c r="${at}"/>`:`<c r="${at}" t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`;}).join('')}</row>`).join('');
 zip.file(costPath,(await zip.file(costPath).async('string')).replace('</sheetData>',xmlRows+'</sheetData>'));
 if(kind!=='scale')return;
 const xmls=new Map();async function patch(sheet,cell,value){const file=paths.get(sheet);if(!file)throw Error('原模板缺少联动表：'+sheet);if(!xmls.has(file))xmls.set(file,await zip.file(file).async('string'));xmls.set(file,writeCell(xmls.get(file),cell,value));}
 const strings=zip.file('xl/sharedStrings.xml')?(await zip.file('xl/sharedStrings.xml').async('string')).match(/<si\b[^>]*>[\s\S]*?<\/si>/g)||[]:[];
 const decode=s=>s.replace(/&(?:amp|lt|gt|quot|apos);/g,c=>({'&amp;':'&','&lt;':'<','&gt;':'>','&quot;':'"','&apos;':"'"}[c]));
 async function fallback(sheet,cell){const file=paths.get(sheet),xml=xmls.get(file)||await zip.file(file).async('string'),c=xml.match(new RegExp('<c\\b[^>]*\\br="'+cell+'"[^>]*>[\\s\\S]*?<\\/c>'))?.[0]||'',v=c.match(/<v>([\s\S]*?)<\/v>/)?.[1];if(/\bt="s"/.test(c))return decode((strings[Number(v)]||'').replace(/<[^>]+>/g,''));return decode(c.match(/<t[^>]*>([\s\S]*?)<\/t>/)?.[1]||v||'');}
 // The original pump table now reads the same ledger; material defaults remain
 // in the original package and are replaced only by explicit selected materials.
 for(let i=0;i<9;i++){const r=i+5,mainRow=i+54;for(const [col,src]of [['J','C'],['K','D'],['L','E'],['M','F'],['O','H']])await patch(main,col+mainRow,{formula:link(e(src+r))});for(const[col,src]of [['N','G'],['P','M']]){const original=await fallback(main,col+mainRow);await patch(main,col+mainRow,{formula:`IF(${e(src+r)}="",${i<5&&col==='N'?'$F$48':quoted(original)},${e(src+r)})`});}}
 for(const [j,p]of pipeKinds.entries()){const n=j+25;for(const [row,col]of [[71,'D'],[91,'E'],[92,'F']])await patch(main,p.column+row,{formula:link(e(col+n))});}
 for(const [i,r]of other.rows.entries()){
  const n=i+5,refcell=c=>ref('其他设备明细',c+n),stateCell=refcell('L'),sourceCell=refcell('K');
  for(const [col,src]of [['B','D'],['C','E'],['D','F'],['F','H']]){
   const original=await fallback('成本核算表',col+r.row);
   const chosen=col==='D'?`IF(AND(COUNT(${refcell(src)})=1,${refcell(src)}>0,MOD(${refcell(src)},1)=0),${refcell(src)},"")`:refcell(src);
   await patch('成本核算表',col+r.row,{formula:`IF(${stateCell}="配置",${chosen},IF(${stateCell}="不配置",${col==='D'?`IF(${sourceCell}<>"",0,"")`:refcell(src)},${quoted(original)}))`});
  }
 }
 for(const [index,target]of [[0,3],[1,19],[2,20],[3,27]]){const r=index+5;await patch('成本核算表','B'+target,{formula:`IF(${e('C'+r)}="","",${e('C'+r)}&" / "&${e('F'+r)}&"kW")`});await patch('成本核算表','D'+target,{formula:link(e('J'+r))});for(const[col,src]of [['C','G'],['F','M']]){const original=await fallback('成本核算表',col+target);await patch('成本核算表',col+target,{formula:`IF(${e(src+r)}="",${quoted(original)},${e(src+r)})`});}}
 for(let i=0;i<2;i++){const r=i+5;for(const [col,src]of [['B','B'],['C','F'],['D','H'],['E','I'],['F','Q'],['G','S'],['K','L'],['L','K'],['M','T']])await patch('电气功率表',col+r,{formula:link(e(src+r))});await patch('电气功率表','N'+r,{formula:`IF(AND(COUNT(M${r},${e('B22')})=2,${e('B22')}>0),M${r}/${e('B22')},"")`});}
 await patch('电气功率表','A5',{value:node.type});await patch('电气功率表','C7',{value:'全设备'});await patch('电气功率表','B7',{formula:`IF(COUNT(${e('B22')})=1,"日量"&${e('B22')}&"m³","日量待确认")`});
 for(const [col,src]of [['D','H'],['E','I'],['F','Q'],['G','S'],['M','T']]){await patch('电气功率表',col+'7',{formula:link(e(src+'16'))});await patch('电气功率表',col+'8',{formula:link(col+'7')});}
 for(const r of [7,8])await patch('电气功率表','N'+r,{formula:`IF(AND(COUNT(M${r},${e('B22')})=2,${e('B22')}>0),M${r}/${e('B22')},"")`});await patch('电气功率表','M9',{formula:`IF(AND(COUNT(M8,${e('B22')})=2,${e('B22')}>0),M8/${e('B22')},"")`});
 for(const [cell,src]of [['D3','B22'],['D6','B19'],['D12','B20'],['D13','B21']])await patch('运行成本分析',cell,{formula:link(e(src))});
 await patch('运行成本分析','D41',{formula:'IF(COUNT(D13,D17,D35,D40,D39)=5,SUM(D13,D17,D35,D40,D39),"")'});
 for(const [cell,den]of [['D42','D3'],['D43',e('D22')]])await patch('运行成本分析',cell,{formula:`IF(AND(COUNT(D41,D6,${den})=3,D6>0,${den}>0),D41/D6/${den},"")`});
 await patch('运行成本分析','C3',{value:'确认日进料体积'});await patch('运行成本分析','E3',{value:'m³/d'});
 for(const [cell,src]of [['D51','D13'],['D54','D41']])await patch('运行成本分析',cell,{formula:link(src)});
 for(const [file,xml]of xmls)zip.file(file,xml);
}
