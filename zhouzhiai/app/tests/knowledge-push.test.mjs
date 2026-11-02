import test from 'node:test';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';import {createRequire} from 'node:module';
import {applyKnowledgeProse} from '../server/knowledge-push.mjs';
const {cleanKnowledgeTips}=createRequire(import.meta.url)('../member-client/companion.cjs');
test('material wording is used only for the exact source revision and untrusted fields never cross the desktop bridge',()=>{
 const tip={id:'a'.repeat(24),text:'不同型号、厚度隔板分开存放，做好标识。',title:'电渗析隔板保存注意事项',label:'正文'};
 const edit={sourceHash:createHash('sha256').update(JSON.stringify(tip)).digest('hex'),decision:'pass',spoken:'电渗析隔板存放时，不同型号、厚度要分开放，做好标识。',expanded:'电渗析隔板存放时，不同型号、厚度要分开放，做好标识。'};
 const prose={[tip.id]:edit};assert.equal(applyKnowledgeProse([tip],prose)[0].spoken,edit.spoken);
 assert.equal(applyKnowledgeProse([{...tip,text:tip.text+' 新版'}],prose)[0].spoken,undefined);
 assert.equal(applyKnowledgeProse([tip],{[tip.id]:{...edit,decision:'revise'}})[0].spoken,undefined);
 const validated=cleanKnowledgeTips([{...tip,spoken:edit.spoken,secret:'not for renderer'}]);assert.equal(validated[0].secret,undefined);assert.equal(validated[0].spoken,edit.spoken);
 const cyclic=[];cyclic.push(cyclic);assert.deepEqual(cleanKnowledgeTips(cyclic),[]);
});
test('full curated catalog and complete safety context survive desktop transport',()=>{
 const card={id:'a'.repeat(24),kind:'curated',text:'机械密封检查',title:'SNS 工艺泵手册',label:'第19页',subject:'SNS 工艺泵的机械密封',details:'先停机、断电并泄压。不可带压拆卸。',headline:'机械密封检查',topic:'维护保养',spoken:'SNS 工艺泵的机械密封，压力和温度限值应查看对应密封操作说明。',expanded:'SNS 工艺泵的机械密封，先停机、断电并泄压。不可带压拆卸。'};
 const catalog=Array.from({length:536},(_,i)=>({...card,id:i.toString(16).padStart(24,'0')}));const output=cleanKnowledgeTips(catalog);assert.equal(output.length,536);assert.equal(output[535].details,card.details);assert.equal(output[535].expanded,card.expanded);
 assert.deepEqual(cleanKnowledgeTips([{...card,expanded:'x'.repeat(10001)}]),[]);
});
