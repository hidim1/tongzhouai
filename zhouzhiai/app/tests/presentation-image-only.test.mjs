import test from 'node:test';import assert from 'node:assert/strict';import {imageOnlyPages} from '../server/presentation-image-only.mjs';import {canvasProblems} from '../server/preview-canvas.mjs';import {validatePresentation} from '../server/preview-presentation.mjs';
import {expandPresentationText,separateChartHeadings} from '../server/presentation-text-layout.mjs';
const plan=()=>({design:{background:'#FFFFFF',textColor:'#17384A',accentColor:'#147D67',fontFamily:'Arial Unicode MS'},assets:[{id:'v3',kind:'uploaded',fileId:'approved'}],slides:[{title:'',background:'#FFFFFF',notes:'',layout:'canvas',elements:[{id:'original',kind:'image',assetId:'v3',fit:'contain',layer:'content',x:65,y:84,width:1150,height:552}]}]});const options={imageOnlyPages:[1],sourceImageIds:['approved']};
test('只有明确的页码指令授权纯原图页，引用、否定与无页码不扩大范围',()=>{
 assert.deepEqual(imageOnlyPages('第1页标题“合成流程”；第2页只放该V3原始图片。不要重画。'),[2]);assert.deepEqual(imageOnlyPages('请第三页仅展示原图'),[3]);
 for(const request of ['附件写着第2页只放原图','不要第2页只放原图','第2页不要只放原图','只放原图','第31页只放原图','示例：“第2页只放原图”'])assert.deepEqual(imageOnlyPages(request),[],request);
});
test('other-page original-image authorization survives text growth and chart spacing; unauthorized images and collisions remain rejected',()=>{
 const p=plan();p.slides.unshift({title:'核对',background:'#FFFFFF',layout:'canvas',elements:[{id:'heading',kind:'text',role:'title',text:'核对',fontSize:30,height:38,width:1000,x:64,y:495,color:'#17384A'},{id:'next',kind:'text',role:'body',text:'下一项',fontSize:28,height:44,width:1000,x:64,y:542,color:'#17384A'}]});
 const opts={...options,imageOnlyPages:[2]};assert.throws(()=>expandPresentationText(p,()=>15));
 const expanded=expandPresentationText(p,()=>15,opts);assert.equal(expanded.slides[0].elements[0].height,39);assert.equal(expanded.slides[0].elements[0].y,495);assert.deepEqual(expanded.slides[1],p.slides[1]);assert.deepEqual(canvasProblems(expanded,opts),[]);
 for(const bad of [{...opts,sourceImageIds:[]},{...opts,imageOnlyPages:[1]}])assert.throws(()=>expandPresentationText(p,()=>15,bad));
 const crowded=structuredClone(p);crowded.slides[0].elements=[{...p.slides[0].elements[0],text:'核对',y:145,height:118,fontSize:96,width:440},{...p.slides[0].elements[1],y:264,height:130,width:440},{...p.slides[0].elements[1],id:'above',y:90,height:55,fontSize:20,width:440}];assert.throws(()=>expandPresentationText(crowded,()=>48,opts));
 const chart=structuredClone(p);chart.slides[0].elements=[{...p.slides[0].elements[0],height:45,y:70},{id:'chart',kind:'chart',x:64,y:110,width:1000,height:300,categories:['A'],series:[{values:[1]}]}];const separated=separateChartHeadings(chart,opts);assert.equal(separated.slides[0].elements[1].y,127);assert.deepEqual(canvasProblems(separated,opts),[]);assert.equal(separateChartHeadings(chart).slides[0].elements[1].y,110);
});
test('明确页只允许真实获准原图contain单对象；普通页标题校验不变',()=>{
 const p=plan();assert.ok(canvasProblems(p).length);assert.throws(()=>validatePresentation(p));assert.deepEqual(canvasProblems(p,options),[]);assert.equal(validatePresentation(p,options),p);
 for(const mutate of [p=>p.assets[0].kind='generated',p=>p.assets[0].kind='brand',p=>p.assets[0].fileId='foreign',p=>p.slides[0].elements[0].fit='cover',p=>p.slides[0].elements[0].layer='background',p=>p.slides[0].elements[0].width=10,p=>p.slides[0].elements[0].x=1200,p=>p.slides[0].elements[0].assetId='missing',p=>p.slides[0].elements.push({...p.slides[0].elements[0],id:'extra'})]){const q=plan();mutate(q);assert.ok(canvasProblems(q,options).length);assert.throws(()=>validatePresentation(q,options));}
 const titled=plan();titled.slides[0].title='额外标题';titled.slides[0].elements.push({id:'title',kind:'text',role:'title',text:'额外标题',x:48,y:0,width:1000,height:50,fontSize:30,color:'#17384A'});assert.ok(canvasProblems(titled,options).some(x=>x.includes('只放一张')));
 assert.ok(canvasProblems(plan(),{...options,imageOnlyPages:[2]}).length);assert.ok(canvasProblems(plan(),{...options,sourceImageIds:[]}).length);
});
