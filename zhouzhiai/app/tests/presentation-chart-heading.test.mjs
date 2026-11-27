import test from 'node:test';import assert from 'node:assert/strict';
import {separateChartHeadings} from '../server/presentation-text-layout.mjs';
import {canvasProblems,presentationFacts} from '../server/preview-canvas.mjs';
const fixture=()=>({assets:[],slides:[{layout:'canvas',title:'金额',background:'#FFFFFF',elements:[
 {id:'title',kind:'text',role:'title',text:'金额',fontSize:44,color:'#112233',x:64,y:48,width:700,height:62},
 {id:'label',kind:'text',role:'body',text:'缺货金额（元）',fontSize:24,color:'#112233',x:112,y:166,width:300,height:36},
 {id:'chart',kind:'chart',chartType:'bar',x:96,y:196,width:760,height:420,categories:['0007','0012','0100'],series:[{name:'金额',values:[125,60,32]}],unit:'元'},
 {id:'foot',kind:'text',role:'caption',text:'未知项目未计入',fontSize:21,color:'#112233',x:96,y:646,width:760,height:40},
 ]}]});
test('真实浅重叠几何用下方留白隔开，保留图表大小、原生数据、编号与文字字号',()=>{
 const raw=fixture();assert.deepEqual(canvasProblems(raw),['第1页正文元素重叠']);const fixed=separateChartHeadings(raw);
 assert.deepEqual(canvasProblems(fixed),[]);assert.equal(fixed.slides[0].elements[2].y,214);assert.equal(presentationFacts(fixed),presentationFacts(raw));assert.deepEqual(fixed.slides[0].elements.filter(e=>e.kind==='text'),raw.slides[0].elements.filter(e=>e.kind==='text'));assert.equal(fixed.slides[0].elements[2].height,420);assert.equal(raw.slides[0].elements[2].y,196);assert.deepEqual(separateChartHeadings(fixed),fixed);
});
test('无足够留白、深重叠、其他遮挡及卡片越界不能靠移动绕过校验',()=>{
 for(const mutate of [p=>p.slides[0].elements[2].height=470,p=>p.slides[0].elements[1].height=80,p=>p.slides[0].elements[3].y=625,p=>p.slides[0].elements.push({id:'card',kind:'shape',layer:'background',geometry:'rect',fill:'#FFFFFF',lineColor:'#FFFFFF',lineWidth:0,x:90,y:190,width:780,height:430})]){const p=fixture();mutate(p);assert.deepEqual(separateChartHeadings(p),p);assert.ok(canvasProblems(p).length);}
});
