import test from 'node:test';
import assert from 'node:assert/strict';
import {tenderDocumentText} from '../server/tender-document-language.mjs';

test('技术响应和方案按工程语言呈现，原始核验记录、偏差和数字不变',()=>{
 const t={summary:'工程check及check.refs缺失，待澄清。',sections:[{title:'核验check',body:'check.refs为空，仍按给定check保持存在偏差。316L 与 304 不一致。工程check.refs待补。'}],issues:['sourceRevision=2，identified=37、difference=0、pending=0。confirmed=false，engineeringApproved=false，complete=false。'],sourceKey:'v1',responses:[{status:'存在偏差'}]};
 const saved=structuredClone(t),doc=tenderDocumentText(t);
 assert.deepEqual(t,saved);assert.deepEqual(doc.responses,t.responses);
 assert.doesNotMatch(JSON.stringify(doc),/check|refs|false|sourceRevision|identified=/);
 assert.match(doc.summary,/工程核对结果及依据缺失，待澄清/);
 assert.match(doc.sections[0].body,/存在偏差。316L 与 304 不一致/);
 assert.match(doc.issues[0],/来源版本 2，可核项数 37、差异项数 0、待核项数 0/);
 assert.match(doc.issues[0],/尚未确认，工程尚未审批，预算尚不完整/);
 assert.deepEqual(tenderDocumentText(doc),doc);
});
test('条款、转义表格、文件名与工程引用逐字保留，不误改英文和中文公式',()=>{
 const q='check.refs | complete=false',file='sourceRevision=2.pdf',ref='单元格 target=10';
 const body=[q,q.replace('|','\\|'),file,ref,'API check valve DN50，设计处理量=15 m³/h。','check.refs为空'].join('\n');
 const t={sections:[{body}],tenderClauses:[{quote:q,check:{refs:[ref]}}]};
 assert.equal(tenderDocumentText(t,[{name:file}]).sections[0].body,body.replace('check.refs为空','尚缺直接工程依据'));
 assert.equal(tenderDocumentText(null),null);
});
