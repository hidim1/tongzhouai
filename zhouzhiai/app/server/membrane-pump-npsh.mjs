import fs from 'node:fs';
import {identifyPump,pumpManual} from './membrane-pump-evidence.mjs';
const data=JSON.parse(fs.readFileSync(new URL('./templates/membrane-flow/pump-npsh-reference95.json',import.meta.url)));
if(data.sourceSHA256!==pumpManual.sha256||data.family!=='95'||data.rpm!==2950||data.polygons.length!==41)throw Error('NPSH参考曲线来源或范围不一致');
// This is a reading interval from the supplied graphic, never a project NPSHr
// input, a supplier performance tolerance, or a pump safety/selection approval.
export function pumpNpshReference(model,q){
 const selected=identifyPump(model);
 if(selected.state!=='recognized'||selected.family!==data.family||selected.rpm!==data.rpm||selected.entry.rpm!==data.rpm||typeof q!=='number'||!Number.isFinite(q)||q<data.qRange[0]||q>data.qRange[1]||q<selected.entry.points[1][0]||q>selected.entry.points.at(-1)[0])return null;
 const c=data.calibration,x=c.x.offset+c.x.scale*q,left=x-c.xUncertaintyPDFPoints,right=x+c.xUncertaintyPDFPoints,hits=[];
 for(const poly of data.polygons){
  for(const p of poly)if(p[0]>=left&&p[0]<=right)hits.push(p[1]);
  for(let i=0;i<poly.length;i++){const a=poly[i],b=poly[(i+1)%poly.length];if(a[0]===b[0])continue;for(const xx of [left,right])if(xx>=Math.min(a[0],b[0])&&xx<=Math.max(a[0],b[0]))hits.push(a[1]+(b[1]-a[1])*(xx-a[0])/(b[0]-a[0]));}
 }
 if(!hits.length)return null;
 const lower=Math.floor((Math.min(...hits)-c.yUncertaintyPDFPoints-c.y.offset)/c.y.scale*10)/10,upper=Math.ceil((Math.max(...hits)+c.yUncertaintyPDFPoints-c.y.offset)/c.y.scale*10)/10;
 return{kind:'handbook-graphic-reference',caption:data.caption,model:selected.prefix+selected.entry.model,family:data.family,rpm:data.rpm,q,qUnit:data.qUnit,readingRange:[lower,upper],unit:data.unit,conditions:data.conditions,source:data.source+' PDF17 / 正文28页 NPSH曲线',sourceSHA256:data.sourceSHA256,revision:data.revision,method:'原图矢量和标注刻度校准，包含线宽与坐标残差，区间向外保留一位小数；不跨图断点或范围外推',scope:data.scope+'；原图未单独声明汽蚀试验判据，不将图名自动当作项目NPSHr确认',projectInput:false,engineeringApproved:false};
}
