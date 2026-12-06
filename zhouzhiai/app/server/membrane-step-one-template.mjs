import {cacheProjectQuantities,cacheDesignResults} from './membrane-quantity-cache.mjs';
import {missingArrangementValues} from '../shared/membrane-case-workflow.mjs';
import {moduleProcessDescription} from '../shared/membrane-process-scope.mjs';
import {otherEquipmentSpec} from '../shared/membrane-bom.mjs';
import JSZip from 'jszip';
import {analyzeStepOneFile} from './membrane-step-one-files.mjs';
import {normalizeStepOne,pressureResults,moduleScopedKeys,moduleConditions} from '../shared/membrane-step-one.mjs';
import {addCoilBasisSheet,addCoilBasisInline} from './membrane-step-one-basis.mjs';
import {addEquipmentSheets} from './membrane-equipment-export.mjs';
import {buildProjectEquipment} from './membrane-project-equipment.mjs';
import {projectEquipmentProjection} from './membrane-project-export.mjs';

const escape=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
const unescape=s=>s.replace(/&(?:amp|lt|gt|quot|apos);/g,x=>({'&amp;':'&','&lt;':'<','&gt;':'>','&quot;':'"','&apos;':"'"}[x]));
function valueFor(record,draft,node){
 const {scope,key,index}=record;
 if(moduleScopedKeys.has(key)&&['global','note'].includes(scope)){const selected=node||draft.processRoutes.nodes[index];const m=moduleConditions(selected,draft.values,draft.notes);return (scope==='global'?m.values:m.notes)[key]??'';}
 if(scope==='global')return key==='labProcess'?moduleProcessDescription(draft,node||draft.processRoutes.nodes[index]):draft.values[key]||'';
 if(scope==='note')return draft.notes[key]??'';
 if(scope==='point'){const [i,j]=key.split('-').map(Number);return draft.points[i]?.[j]??'';}
 const route=node||draft.processRoutes.nodes[index];
 if(scope==='calculated')return pressureResults(route?.values||{})[key]??'';
 if(scope==='node')return route?.values?.[key]??'';
 if(scope==='nodeNote')return route?.notes?.[key]??'';
 if(scope==='review')return route?.review?.values?.[key]??'';
 if(scope==='equipment')return route?.review?.equipment?.inputs?.[key]??'';
 return '';
}
function display(value,record,draft,native=false){
 if(record.embeddedText)return {text:record.embeddedText.replace(/([（(])\s*\d*(?:\.\d+)?\s*([）)])/,'$1'+(value??'')+'$2'),number:false};
 if(value===''||value==null)return {text:'',number:false};
 if(record.inputType==='date'&&/^\d{4}-\d{2}-\d{2}$/.test(value))return {text:String((Date.parse(value+'T00:00:00Z')-Date.UTC(1899,11,30))/86400000),number:true};
 if(record.inputType==='number'&&Number.isFinite(Number(value)))return {text:String(Number(value)/(record.percent&&['C12','fluxDiscount','waterDiscount'].includes(record.key)?100:1)),number:true};
 if(['B55','B59'].includes(record.key)){try{const v=JSON.parse(value);if(native)return {text:(v.selected||[]).join('；')+(v.notes?'\n补充说明：'+v.notes:''),number:false};const other=v.selected?.includes('其他')?draft.notes?.[record.key+'Other']||'':'';return {text:[...(v.selected||[]),other?'其他说明：'+other:'',v.notes?'补充说明：'+v.notes:''].filter(Boolean).join('；'),number:false};}catch{}}
 return {text:String(value),number:false};
}
function replaceCell(xml,address,value){
 const match=new RegExp('<c\\b([^>]*\\br="'+address+'"[^>]*?)\\s*\\/>|<c\\b([^>]*\\br="'+address+'"[^>]*?)>([\\s\\S]*?)<\\/c>');
 const original=xml.match(match);if(original&&/<f(?:\s|>|\/)/.test(original[3]||''))return {xml,formula:true};
 const attrs=(original?.[1]||original?.[2]||' r="'+address+'"').replace(/\s+t="[^"]*"/g,''),rich=original?.[3]?.match(/<rPr\b[^>]*>[\s\S]*?<\/rPr>/)?.[0]||'';
 const body=value.text===''?'':value.number?'<v>'+value.text+'</v>':'<is>'+(rich?'<r>'+rich:'')+'<t xml:space="preserve">'+escape(value.text)+'</t>'+(rich?'</r>':'')+'</is>';
 const next='<c'+attrs+(value.text!==''&&!value.number?' t="inlineStr"':'')+'>'+body+'</c>';
 if(original)return {xml:xml.replace(match,()=>next),formula:false};
 const row=address.match(/\d+$/)[0],rowPattern=new RegExp('(<row\\b[^>]*\\br="'+row+'"[^>]*>)([\\s\\S]*?)(<\\/row>)');
 if(!rowPattern.test(xml))throw Error('原表缺少填写行，无法保留原格式');
 const column=ref=>[...ref.match(/^[A-Z]+/)[0]].reduce((n,c)=>n*26+c.charCodeAt(0)-64,0);
 return {xml:xml.replace(rowPattern,(_,start,contents,end)=>{const greater=[...contents.matchAll(/<c\b[^>]*\br="([A-Z]+\d+)"/g)].find(m=>column(m[1])>column(address));return start+(greater?contents.slice(0,greater.index)+next+contents.slice(greater.index):contents+next)+end;}),formula:false};
}

// External-link caches are not formula dependencies. Inspect only formula and
// name expressions, including validation/chart expressions, without altering them.
export async function hasExternalFormulaReferences(zip){
 for(const [file,entry] of Object.entries(zip.files)){
  if(entry.dir||!/^xl\/(?:workbook\.xml|(?:worksheets|charts|tables)\/.*\.xml)$/.test(file))continue;
  const xml=await entry.async('string');
  for(const match of xml.matchAll(/<(?:[\w]+:)?(f|formula|formula1|formula2|definedName)\b[^>]*>([\s\S]*?)<\/(?:[\w]+:)?\1>/g)){
   const expression=unescape(match[2]);
   // INDIRECT may evaluate a quoted reference; other string literals are data.
   const code=/\bINDIRECT\s*\(/i.test(expression)?expression:expression.replace(/"(?:[^"]|"")*"/g,'""');
   if(/(?:'(?:[^']|'')*\[[^\[\]\r\n]+\](?:[^']|'')*'|\[[^\[\]\r\n]+\][^\s!+*\/(),;:<>=]*)!/.test(code))return true;
  }
 }
 return false;
}

// Patch only the input cells inside the existing OOXML package. Images, merges,
// formulas, cell styles, column widths, print settings and other sheets survive.
export async function fillStepOneTemplate(bytes,input,kind,{nodeId,originalSheetsOnly=false,projectEquipmentPricing=null,sourceBackfill=null}={}){
 const draft=normalizeStepOne(input),analysis=await analyzeStepOneFile(bytes,kind,{includeEmpty:true}),nodes=draft.processRoutes.nodes.filter(n=>n.type);
 for(const selected of nodes)if(selected.review?.values)Object.assign(selected.review.values,missingArrangementValues(selected));
 let node=null;
 if(analysis.native){if(analysis.routeTypes.length!==nodes.length||analysis.routeTypes.some((type,i)=>type!==nodes[i]?.type))throw Error('原表的工艺流程与当前项目不同，请上传对应原表，避免改变原格式');}
 else{node=nodeId?nodes.find(n=>n.id===nodeId):nodes.length===1?nodes[0]:nodes.length===0?{id:null,type:'卷式纳滤',values:{},review:{}}:null;if(!node)throw Error('请选择本次导出的工艺节点；每份原表对应一个节点');if(!['卷式纳滤','卷式反渗透'].includes(node.type))throw Error('当前内置原表适用于卷式压力膜，该工艺的原格式模板待补充');}
 const zip=await JSZip.loadAsync(bytes),workbook=await zip.file('xl/workbook.xml').async('string'),rels=await zip.file('xl/_rels/workbook.xml.rels').async('string'),paths=new Map(),xmls=new Map();
 for(const sheet of workbook.matchAll(/<sheet\b([^>]*?)\/?\s*>/g)){const name=unescape(sheet[1].match(/\bname="([^"]*)"/)?.[1]||''),rid=sheet[1].match(/\br:id="([^"]*)"/)?.[1];if(!rid)continue;const relation=[...rels.matchAll(/<Relationship\b([^>]*?)\/?\s*>/g)].find(r=>r[1].match(/\bId="([^"]*)"/)?.[1]===rid),target=relation?.[1].match(/\bTarget="([^"]*)"/)?.[1];if(target)paths.set(name,target.startsWith('/')?target.slice(1):'xl/'+target);}
 let filled=0,preservedFormulaInputs=0;const mapped=new Set();
 for(const record of analysis.records){if(!analysis.native&&record.scope==='review'&&otherEquipmentSpec(record.key))continue;const at=record.source.lastIndexOf('!'),sheet=record.source.slice(0,at),address=record.source.slice(at+1),file=paths.get(sheet);if(!file||!/^[A-Z]+\d+$/.test(address))continue;const value=valueFor(record,draft,node);if(record.preserveDefault&&(value===''||value==null))continue;const token=file+':'+address;if(mapped.has(token))continue;mapped.add(token);if(!xmls.has(file))xmls.set(file,await zip.file(file).async('string'));const result=replaceCell(xmls.get(file),address,display(value,record,draft,analysis.native));xmls.set(file,result.xml);if(result.formula)preservedFormulaInputs++;else filled++;}
 if(!filled)throw Error('原表中没有可回填字段');
 const materialReference=paths.get('标准壁厚表');
 for(const [file,xml]of xmls)zip.file(file,xml);
 let projectEquipment=null;
 if(!analysis.native){if(originalSheetsOnly){await addCoilBasisInline(zip,paths,node,kind,moduleConditions(node,draft.values,draft.notes).values);projectEquipment=buildProjectEquipment(draft,node,projectEquipmentPricing,sourceBackfill);await projectEquipmentProjection(zip,paths,draft,node,projectEquipment,kind);}else{await addCoilBasisSheet(zip,paths,node,kind);await addEquipmentSheets(zip,paths,draft,node,kind);}}
 // Remove only cached formula results. Office recalculates the original formulas
 // on open, rather than displaying values left over from the source project.
 for(const file of Object.keys(zip.files).filter(p=>/^xl\/worksheets\/[^/]+\.xml$/.test(p)&&p!==materialReference)){const xml=await zip.file(file).async('string');zip.file(file,xml.replace(/<c\b[^>]*\/>|<c\b[^>]*>[\s\S]*?<\/c>/g,c=>/<f(?:\s|>|\/)/.test(c)?c.replace(/<v(?:\s[^>]*)?>[\s\S]*?<\/v>|<v\s*\/>/g,''):c));}
 if(projectEquipment&&kind==='scale')await cacheProjectQuantities(zip,paths);
 if(projectEquipment)await cacheDesignResults(zip,paths);
 const calc='<calcPr calcId="191029" fullCalcOnLoad="1" forceFullCalc="1"/>';
 let updatedWorkbook=await zip.file('xl/workbook.xml').async('string');
 if(originalSheetsOnly&&!analysis.native){
  // Legacy templates carry orphan named ranges pointing at deleted external
  // files. Remove only unused broken names, never replace a live formula.
  const formulas=(await Promise.all(Object.keys(zip.files).filter(p=>/^xl\/worksheets\/[^/]+\.xml$/.test(p)).map(p=>zip.file(p).async('string')))).flatMap(xml=>[...xml.matchAll(/<(?:f|formula1|formula2)\b[^>]*>([\s\S]*?)<\/(?:f|formula1|formula2)>/g)].map(m=>unescape(m[1])));
  updatedWorkbook=updatedWorkbook.replace(/<definedName\b([^>]*)>([\s\S]*?)<\/definedName>/g,(all,attrs,target)=>{
   if(!target.includes('#REF!'))return all;
   const name=unescape(attrs.match(/\bname="([^"]*)"/)?.[1]||'');
   const escapedName=name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),pattern=new RegExp('(^|[^A-Za-z0-9_.\\\\])'+escapedName+'(?=$|[^A-Za-z0-9_.\\\\])','i');
   if(!name||formulas.some(f=>pattern.test(f)))throw Error('模板含正在使用的失效命名引用，需修复来源：'+name);
   return '';
  }).replace('<definedNames></definedNames>','');
 }

 zip.file('xl/workbook.xml',/<calcPr\b/.test(updatedWorkbook)?updatedWorkbook.replace(/<calcPr\b[^>]*(?:\/>|>[\s\S]*?<\/calcPr>)/,calc):updatedWorkbook.replace('</workbook>',calc+'</workbook>'));
 return {bytes:await zip.generateAsync({type:'nodebuffer',compression:'DEFLATE'}),filled,preservedFormulaInputs,originalFormat:true,nodeId:node?.id||null,projectEquipment,externalFormulas:await hasExternalFormulaReferences(zip)};
}
