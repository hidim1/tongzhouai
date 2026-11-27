import test from 'node:test';import assert from 'node:assert/strict';
import {expandPresentationText,normalizePresentationContrast,textContrast} from '../server/presentation-text-layout.mjs';import {presentationFacts} from '../server/preview-canvas.mjs';
const box={id:'percent',kind:'text',role:'title',text:'75%',fontSize:96,bold:true,color:'#112233',x:72,y:145,width:440,height:118};
const fixture=()=>({assets:[],slides:[{title:'75%',layout:'canvas',background:'#FFFFFF',notes:'原文',elements:[structuredClone(box)]}]});
test('浅蓝底重点文字达到原有4.5对比要求，保留内容字号与色彩方向',()=>{
 const plan=fixture();plan.slides[0].background='#F4F9FF';plan.slides[0].elements[0].color='#1677C8';assert.ok(textContrast('#1677C8','#F4F9FF')<4.5);
 const result=normalizePresentationContrast(plan);assert.ok(textContrast(result.slides[0].elements[0].color,'#F4F9FF')>=4.5);assert.equal(presentationFacts(result),presentationFacts(plan));assert.equal(result.slides[0].elements[0].fontSize,96);assert.equal(plan.slides[0].elements[0].color,'#1677C8');
 const image=fixture();image.slides[0].elements.push({kind:'image',layer:'background'});image.slides[0].elements[0].color='#EEEEEE';assert.deepEqual(normalizePresentationContrast(image),image);
});
test('按真实行高补足已有留白，保留字号、内容、数据和原始对象不变',()=>{
 const plan=fixture(),result=expandPresentationText(plan,()=>48);assert.equal(result.slides[0].elements[0].height,125);assert.equal(plan.slides[0].elements[0].height,118);assert.equal(presentationFacts(result),presentationFacts(plan));assert.equal(result.slides[0].elements[0].fontSize,96);
 assert.deepEqual(expandPresentationText(result,()=>48),result);
});
test('扩高不能遮挡相邻内容、越界或借此缩小字号，错误定位具体页和元素',()=>{
 const crowded=fixture();crowded.slides[0].elements.push({...box,id:'next',role:'body',text:'下一项',y:264,height:130});
 const upward=expandPresentationText(crowded,()=>48);assert.equal(upward.slides[0].elements[0].y,138);
 crowded.slides[0].elements.push({...box,id:'above',role:'body',text:'上一项',fontSize:20,y:90,height:55});
 assert.throws(()=>expandPresentationText(crowded,()=>48),/第1页 percent.*125px/);
 const edge=fixture();edge.slides[0].elements[0].y=600;edge.slides[0].elements.push({...box,id:'above-edge',role:'body',text:'上一项',fontSize:20,y:545,height:55});assert.throws(()=>expandPresentationText(edge,()=>48),/越界/);
 const wrapped=fixture();wrapped.slides[0].elements[0].width=100;assert.equal(expandPresentationText(wrapped,()=>48).slides[0].elements[0].height,250);
});
