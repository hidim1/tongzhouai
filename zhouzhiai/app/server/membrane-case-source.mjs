import {coilCaseDesign} from '../shared/membrane-case-design.mjs';
import {identifyPump,pumpCandidates,pumpManual,interpolatePump} from './membrane-pump-evidence.mjs';
const norm=x=>String(x??'').replace(/[\s（）()]/g,'');
const scalar=c=>c?.formula?null:typeof c?.value==='object'?c?.value?.richText?.map(r=>r.text).join('')??null:c?.value??null;
// Read technical fields only. Do not include customer identity or execute workbook text.
export function readCaseSource(sheet,rows,numeric){
 let start=null;sheet.eachRow(row=>row.eachCell(c=>{if(norm(scalar(c))==='工艺设计参数')start=start===null?row.number:Math.min(start,row.number);}));
 if(start===null)return{available:false,reason:'未唯一识别规模参数区，未猜测单元格位置'};
 const sources={},find=(labels,{min=start,minCol=1,maxCol=8}={})=>{const found=[];sheet.eachRow(row=>{if(row.number<min)return;row.eachCell(c=>{if(c.col<minCol||c.col>maxCol||c.isMerged&&c.master.address!==c.address)return;if(labels.includes(norm(scalar(c))))found.push(sheet.getCell(row.number,c.col+1));});});return found.length===1?found[0]:null;};
 const values={},review={},put=(target,key,labels,options)=>{const c=find(labels,options);if(!c)return;const value=c.formula?numeric(sheet,c.address):scalar(c);if(value===null||value===undefined||value==='')return;target[key]=String(value).trim();sources[key]={cell:sheet.name+'!'+c.address,formula:c.formula||null};};
 for(const[key,labels]of Object.entries({C10:['单套进料总量'],C11:['设计工作时间'],C12:['回收率%','回收率'],C15:['加水体积'],F7:['设计膜通量'],F10:['膜元件型号','膜元件型号参考'],F11:['膜元件面积'],F14:['设计最高压力'],C8:['运行模式'],C9:['清洗模式'],F19:['泵材质'],F21:['膜壳材质'],F22:['外围管道材质'],F23:['供料浓缩管路材质'],F24:['高压管路材质'],F25:['透析管路材质']}))put(values,key,labels);
 for(const[key,labels]of Object.entries({cores:['选用膜壳装芯数'],shells:['选用膜壳数量支','选用膜壳数量'],loopGroups:['设计内循环组数'],loopFlowA:['设计单支膜壳循环流量m3/h']}))put(review,key,labels,{minCol:9,maxCol:16});
 const layout=find(['设计内循环排列形式'],{minCol:9,maxCol:16});if(layout)for(const[i,key]of ['shellsA','groupsA','shellsB','groupsB'].entries()){const c=sheet.getCell(layout.row,layout.col+i),v=scalar(c);if(v!==null&&v!==''){review[key]=String(v);sources[key]={cell:sheet.name+'!'+c.address,formula:c.formula||null};}}
 const header=find(['泵选项'],{minCol:9,maxCol:16}),pumps=[];
 if(header)for(let i=0;i<9;i++){const at=header.row+1+i,get=offset=>{const c=sheet.getCell(at,header.col+offset);return c.formula?numeric(sheet,c.address):scalar(c);},model=get(0),flow=get(1),head=get(2),power=get(3),material=get(4),quantity=get(5),brand=get(6),identity=identifyPump(model||'');
  const selected={index:i,name:String(scalar(sheet.getCell(at,header.col-1))||''),model:model?String(model):null,flow:typeof flow==='number'?flow:null,head:typeof head==='number'?head:null,power:typeof power==='number'?power:null,material:material?String(material):null,quantity:typeof quantity==='number'?quantity:null,brand:brand?String(brand):null,source:sheet.name+'!'+sheet.getCell(at,header.col).address,manual:{state:identity.state,reason:identity.reason,source:pumpManual.source,sourceSHA256:pumpManual.sha256,sourcePage:identity.sourcePage||null,headAtDuty:identity.entry&&typeof flow==='number'?interpolatePump(identity.entry.points,flow):null,motorRatedKw:identity.entry?.motorRatedKw??null,rating:identity.rating??null},candidates:typeof flow==='number'&&typeof head==='number'?pumpCandidates(flow,head):[],engineeringApproved:false};pumps.push(selected);
 }
 // Show independent arithmetic branches; do not set a project design-basis choice.
 const recovery=values.C12!==undefined?coilCaseDesign(values,{...review,designBasis:'回收率'}):null;
 const comparisons=[];for(const [name,expected]of [['膜壳',review.shells===undefined?null:Number(review.shells)],['膜元件',recovery?.selectedElements??null]]){const row=rows.find(r=>r.name===name);if(row&&expected!==null&&row.referenceQuantity!==null&&expected!==row.referenceQuantity)comparisons.push({name,scaleQuantity:expected,costQuantity:row.referenceQuantity,costSource:row.sourceRef,status:'conflict',reason:'同一工作簿规模配置与成本表数量不同，保留差异，不自动选用其中一版'});}
 return{available:true,values,review,sources,designBasisSelected:null,independentCalculations:{recovery},pumps,comparisons,sourcePolicy:'规模输入、原成本行、图纸分别保留。候选及估算不等于实际安装/厂家批准；运行模式和适用范围必须匹配。',engineeringApproved:false};
}
