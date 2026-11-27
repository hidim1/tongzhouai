import test from'node:test';import assert from'node:assert/strict';import{assistantFileStatus}from'../server/assistant-file-status.mjs';
const page=(n,uncertain=[])=>({page:n,text:'合成页'+n,tables:[],uncertain}),file=()=>({id:'scan',status:'已提取文本',text:'第1页\n\n第2页\n',pageCount:2,scanPages:[1,2]});
test('纯扫描页码不是正文，部分识别与疑点计数不冒充完整审阅',()=>{
 const f=file();assert.equal(assistantFileStatus(f),'扫描页待识别');f.ocr={signature:'a'.repeat(64),totalPages:2,pages:{1:page(1)}};assert.equal(assistantFileStatus(f),'扫描页已识别 1/2');f.ocr.pages[2]=page(2,['模糊编号','模糊编号','']);const before=structuredClone(f);assert.equal(assistantFileStatus(f),'扫描页已识别 2/2 · 1处待核对');assert.deepEqual(f,before);assert.doesNotMatch(assistantFileStatus(f),/已核实|审阅完成|准确|置信/);
});
test('混合PDF只按实际扫描页计数，不能将文字层或别页OCR算作扫描完成',()=>{
 const f={...file(),scanPages:[2]};assert.equal(assistantFileStatus(f),'文字层已提取 · 扫描页待识别');f.ocr={signature:'a'.repeat(64),totalPages:2,pages:{1:page(1)}};assert.equal(assistantFileStatus(f),'文字层已提取 · 扫描页待识别');f.ocr.pages[2]=page(2);assert.equal(assistantFileStatus(f),'文字层已提取 · 扫描页已识别 1/1');f.ocr.pages[2].page=1;assert.equal(assistantFileStatus(f),'文字层已提取 · 扫描页待识别');
});
test('识别元数据不完整、解析错误与普通文件各自保留真实状态',()=>{
 const f=file();for(const ocr of [{pages:{1:page(1)}},{signature:'a'.repeat(64),totalPages:1,pages:{1:page(1)}}])assert.equal(assistantFileStatus({...f,ocr}),'扫描页待识别');assert.equal(assistantFileStatus({...f,error:'读取失败'}),'解析失败');assert.equal(assistantFileStatus({...f,pageCount:0}),'扫描状态待核对');assert.equal(assistantFileStatus({...f,scanPages:[3]}),'扫描状态待核对');
 for(const original of [{status:'已提取文本',text:'正文'},{status:'图片参考',unsupported:true},{status:'仅归档・3D待解析',unsupported:true},{status:'无可读文本',scanPages:[]}])assert.equal(assistantFileStatus(original),original.status);
});
