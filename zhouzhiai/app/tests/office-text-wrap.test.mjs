import test from 'node:test';import assert from 'node:assert/strict';
import {wrapOfficeText} from '../server/office-text-wrap.mjs';
import {expandPresentationText} from '../server/presentation-text-layout.mjs';
test('按词换行，超宽词重新起行，不丢字、空格、显式换行、组合字符或单位',()=>{
 const char=()=>10;assert.deepEqual(wrapOfficeText('aaa bbbbb cc',80,char),['aaa ','bbbbb cc']);
 assert.deepEqual(wrapOfficeText('WWWW WWWW',30,char),['WWW','W ','WWW','W']);
 for(const source of ['甲乙，丙丁。','第一行\n\n第二行','数量12.5 m³/h；压力0.35 MPa。','编号001与0002','cafe\u0301 👩‍💻 你好'])assert.equal(wrapOfficeText(source,80,char).join(''),source.replace(/\n/g,''));
 assert.deepEqual(wrapOfficeText('甲乙，丙',20,char),['甲','乙，','丙']);
 assert.deepEqual(wrapOfficeText('👩‍💻👩‍💻',10,()=>10),['👩‍💻','👩‍💻']);
 assert.ok(wrapOfficeText('甲12.5 m³/h乙',90,char).some(line=>line.includes('12.5 m³/h')));
});
test('PPT补足按词行高时保持阅读顺序，不跳过相邻段落或缩字',()=>{
 const box=(id,text,y,h=100)=>({id,kind:'text',role:'body',text,fontSize:20,bold:false,color:'#112233',x:64,y,width:120,height:h});
 const title={...box('title','标题',54,50),role:'title'},body=box('body','aaaa bbbbb cccc ddddd eeee fffff gggg hhhhh',170,60),next=box('next','下一项',300,60),plan={assets:[],slides:[{layout:'canvas',title:'标题',background:'#FFFFFF',notes:'',elements:[title,body,next]}]};
 const revised=expandPresentationText(plan,()=>10),e=revised.slides[0].elements[1];assert.equal(e.text,body.text);assert.equal(e.fontSize,20);assert.ok(e.y>=104&&e.y+e.height<=300);assert.equal(revised.slides[0].elements[2].y,300);
 const blocked=structuredClone(plan);blocked.slides[0].elements[0].height=110;blocked.slides[0].elements[2].y=260;assert.throws(()=>expandPresentationText(blocked,()=>10),/文字区域不足/);
});
