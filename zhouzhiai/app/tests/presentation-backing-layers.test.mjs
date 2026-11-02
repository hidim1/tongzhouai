import test from 'node:test';import assert from 'node:assert/strict';import {canvasProblems,normalizePresentationLayers,presentationFacts} from '../server/preview-canvas.mjs';
const shape={id:'badge',kind:'shape',geometry:'ellipse',fill:'#0066AA',lineColor:'#0066AA',lineWidth:0,layer:'content',x:70,y:60,width:90,height:90};
const label={id:'label',kind:'text',text:'工作安排',role:'title',fontSize:24,color:'#FFFFFF',bold:true,x:80,y:85,width:70,height:40};
const plan=elements=>({assets:[],slides:[{title:'工作安排',background:'#FFFFFF',notes:'',elements}]});
test('explicit earlier badge and label retain facts and paint order while fixing the backing layer',()=>{
 const p=plan([shape,label]);assert.ok(canvasProblems(p).includes('第1页正文元素重叠'));const fixed=normalizePresentationLayers(p);
 assert.equal(fixed.slides[0].elements[0].layer,'background');assert.equal(p.slides[0].elements[0].layer,'content');assert.deepEqual(canvasProblems(fixed),[]);assert.equal(presentationFacts(fixed),presentationFacts(p));assert.deepEqual(normalizePresentationLayers(fixed),fixed);
});
test('partial overlaps, foreground covers and later background images cannot be silently reclassified',()=>{
 for(const elements of [[shape,{...label,x:140}],[label,shape],[shape,label,{id:'background',kind:'image',layer:'background',x:0,y:0,width:1280,height:720,assetId:'photo'}]]){
  const fixed=normalizePresentationLayers(plan(elements));assert.equal(fixed.slides[0].elements.find(e=>e.id==='badge').layer,'content');
 }
 const fixed=normalizePresentationLayers(plan([shape,label,{...label,id:'second'}]));assert.ok(canvasProblems(fixed).includes('第1页正文元素重叠'),'Text to text overlap must remain rejected');
});

test('missing presentation data stays available for the ordinary business validation',()=>{
 assert.equal(normalizePresentationLayers(null),null);const p={design:{}};assert.equal(normalizePresentationLayers(p),p);
});
