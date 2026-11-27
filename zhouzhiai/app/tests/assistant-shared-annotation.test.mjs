import test from 'node:test';import assert from 'node:assert/strict';import {sharedAnnotationIssues} from '../server/assistant-document-formatting.mjs';
const job={message:'交付Excel和3页PPT，只交付这两份文件，两份都注明合成测试，非真实业务。',deliveryFormats:['xlsx','pptx']};
const draft=()=>({files:[{format:'xlsx',title:'合成测试（非真实业务）',body:''},{format:'pptx',title:'合成测试，非真实业务',presentation:{slides:[{layout:'canvas',title:'合成物资',notes:'合成测试，非真实业务',elements:[{kind:'text',text:'物资核对'}]}]}}]});
test('every requested generated file must visibly include the direct shared annotation; PPT name and notes do not suffice',()=>{
 const p=draft();assert.deepEqual(sharedAnnotationIssues(p,job),['pptx成果的可见内容缺少“合成测试，非真实业务”标注']);p.files[1].presentation.slides[0].elements.push({kind:'text',text:'合成测试（非真实业务）'});assert.deepEqual(sharedAnnotationIssues(p,job),[]);p.files[0].title='核对表';assert.match(sharedAnnotationIssues(p,job)[0],/^xlsx/);
});
test('no automatic annotation contract for native files, negative requests, examples or indirect source instructions',()=>{
 const p=draft();for(const j of [{...job,editOnly:true},{message:'不要两份都注明合成测试，非真实业务。'},{message:'请解释“每份都注明合成测试”是什么意思。'},{message:'附件写着两份都注明合成测试，请总结附件。'}])assert.deepEqual(sharedAnnotationIssues(p,j),[]);
});
