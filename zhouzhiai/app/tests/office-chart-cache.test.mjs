import test from 'node:test';import assert from 'node:assert/strict';import JSZip from 'jszip';import {refreshWorkbookChartCaches} from '../server/office-chart-cache.mjs';import {readPart,tags} from '../server/office-package.mjs';
const ns='http://schemas.openxmlformats.org/drawingml/2006/chart';
function chart(prefix,refs){const p=prefix?prefix+':':'';return '<'+p+'chartSpace xmlns'+(prefix?':'+prefix:'')+'="'+ns+'"><'+p+'chart><'+p+'plotArea><'+p+'barChart><'+p+'barDir val="col"/><'+p+'style val="10"/>'+refs.map(({kind='num',formula,values})=>'<'+p+kind+'Ref><'+p+'f>'+formula.replace(/&/g,'&amp;')+'</'+p+'f><'+p+kind+'Cache><'+p+'ptCount val="'+values.length+'"/>'+values.map((v,i)=>'<'+p+'pt idx="'+i+'"><'+p+'v>'+v+'</'+p+'v></'+p+'pt>').join('')+'</'+p+kind+'Cache></'+p+kind+'Ref>').join('')+'</'+p+'barChart></'+p+'plotArea></'+p+'chart></'+p+'chartSpace>';}
function zip(xml){return new JSZip().file('xl/charts/chart1.xml',xml);}
async function values(z){const $=await readPart(z,'xl/charts/chart1.xml');return [...tags($,'numRef').toArray(),...tags($,'strRef').toArray()].map(n=>({formula:tags($,'f',$(n)).text(),values:tags($,'pt',$(n)).toArray().map(p=>tags($,'v',$(p)).text())}));}
test('原生工作簿图表缓存兼容默认及任意前缀，输出使用原图表命名空间且保留公式与样式',async()=>{
 for(const [sourcePrefix,recalculatedPrefix] of [['','c'],['z',''],['c','q']]){
  const original=chart(sourcePrefix,[{formula:"'任务表'!$D$5:$D$6",values:['12','8']},{kind:'str',formula:"'任务表'!$A$5:$A$6",values:['Mon','Tue']}]),source=zip(original),fresh=zip(chart(recalculatedPrefix,[{formula:'任务表!D5:D6',values:['15','8']},{kind:'str',formula:'任务表!A5:A6',values:['Monday','Tuesday']}]));
  assert.equal((await refreshWorkbookChartCaches(source,fresh)).refreshedChartReferences,2);assert.deepEqual((await values(source)).map(v=>v.values),[['15','8'],['Monday','Tuesday']]);assert.deepEqual((await values(source)).map(v=>v.formula),["'任务表'!$D$5:$D$6","'任务表'!$A$5:$A$6"]);
  const $=await readPart(source,'xl/charts/chart1.xml'),expected=await readPart(zip(original),'xl/charts/chart1.xml');for(const name of ['numCache','strCache']){tags($,name).remove();tags(expected,name).remove();}assert.equal($.xml(),expected.xml());
  const xml=await source.file('xl/charts/chart1.xml').async('string');if(sourcePrefix!=='c')assert.doesNotMatch(xml,/<c:/);if(!sourcePrefix)assert.match(xml,/<numCache>/);
 }
});
test('图表引用保留工作表名内空格，不把A B与AB合并后误用另一张表的数据',async()=>{
 const source=zip(chart('c',[{formula:"'A B'!$B$2:$B$3",values:['1','2']},{formula:'AB!$B$2:$B$3',values:['10','20']}])),fresh=zip(chart('c',[{formula:"'A B'!B2:B3",values:['3','4']},{formula:"'AB'!B2:B3",values:['30','40']}]));await refreshWorkbookChartCaches(source,fresh);assert.deepEqual((await values(source)).map(v=>v.values),[['3','4'],['30','40']]);
});
test('重算图表引用缺失、类型不一致或相同引用产生冲突缓存时停止，不能静默留用旧值',async()=>{
 const source=()=>zip(chart('',[{formula:'Sheet1!B2:B3',values:['1','2']}]));
 for(const fresh of [zip(chart('c',[{formula:'Other!B2:B3',values:['3','4']}])),zip(chart('c',[{kind:'str',formula:'Sheet1!B2:B3',values:['a','b']}])),zip(chart('c',[{formula:'Sheet1!B2:B3',values:['3','4']},{formula:"'Sheet1'!$B$2:$B$3",values:['30','40']}]))])await assert.rejects(refreshWorkbookChartCaches(source(),fresh),/图表计算结果无法核对/);
});
