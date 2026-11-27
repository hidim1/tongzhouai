import test from 'node:test';import assert from 'node:assert/strict';
import {sourceFreeWriting} from '../server/assistant-audit-context.mjs';
test('短写作快速路径只适用于无来源、无动作证据的写作，研究、原件与知识库保持完整路径',()=>{
 const job={message:'沿用刚才的信息做一页Word交接议程',deliveryFormats:['docx'],fileIds:[],priorOutputIds:[],files:[],checkpoint:{workPlan:{steps:[{id:'request',fileIds:[]}]}}};
 assert.equal(sourceFreeWriting(job,{files:[]}),true);
 for(const message of ['核实最新政策写成Word','搜索资料后生成PDF','从知识库整理Word','记住我的表达偏好并生成Word','按附件原件翻译成英文','为Word配图'])assert.equal(sourceFreeWriting({...job,message},{files:[]}),false,message);
 for(const change of [{editOnly:true},{fileIds:['source']},{priorOutputIds:['prior']},{files:[{id:'created'}]},{deliveryFormats:['xlsx']},{deliveryFormats:['pptx']},{checkpoint:{webSources:{x:{}}}},{checkpoint:{toolReceipts:[{tool:'zhouzhi_calculate',failed:false}]}},{checkpoint:{workPlan:{steps:[{fileIds:['source']}]}}}])assert.equal(sourceFreeWriting({...job,...change},{files:[]}),false);
 assert.equal(sourceFreeWriting(job,{files:[{id:'unexpected'}]}),false);
});
