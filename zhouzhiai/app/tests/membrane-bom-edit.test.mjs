import test from 'node:test';
import assert from 'node:assert/strict';
import {createCellCommit} from '../src/bom-edit.mjs';

function cell(saved) {
  const commit = createCellCommit();
  const c = {saved, draft:null, writes:[]};
  c.type = text => { c.draft = {text}; };
  c.blur = () => commit(c.draft, c.saved, text => new Promise((resolve,reject) => {
    c.writes.push({text, reject, finish(){c.saved=text; resolve();}});
  }), draft => { if (c.draft === draft) c.draft = null; });
  return c;
}

test('规格、材质、数量在首次保存返回前改回原值，仍按顺序保存两次',async()=>{
  for(const [original,other] of [['DN100','DN80'],['316L','304'],['1','7'],['','0']]){
    const c=cell(original);
    c.type(other);const first=c.blur();
    c.type(original);const last=c.blur();
    assert.deepEqual(c.writes.map(w=>w.text),[other,original]);
    c.writes[0].finish();await first;
    assert.equal(c.draft.text,original);
    c.writes[1].finish();await last;
    assert.equal(c.draft,null);assert.equal(c.saved,original);
  }
});

test('回执保留尚在编辑的草稿，重复失焦不重复写入',async()=>{
  const c=cell('1');
  c.type('7');const first=c.blur();
  c.type('1');c.writes[0].finish();await first;
  assert.equal(c.draft.text,'1');
  const second=c.blur();c.type('1');await c.blur();
  assert.equal(c.writes.length,2);
  c.writes[1].finish();await second;assert.equal(c.draft,null);
});

test('失败后保留原输入，改回已保存值也重新提交以解除未保存状态',async()=>{
  const c=cell('1');
  c.type('-1');const first=c.blur();c.writes[0].reject(Error('数量无效'));await first;
  assert.equal(c.draft.text,'-1');
  c.type('1');const next=c.blur();c.writes[1].finish();await next;
  assert.equal(c.draft,null);await c.blur();assert.equal(c.writes.length,2);
});

test('不同单元格互不影响，先前失败不能覆盖后续成功，未改动不写入',async()=>{
  const a=cell('304'),b=cell('304');
  a.type(' 304 ');await a.blur();assert.equal(a.writes.length,0);
  a.type('316');const p=a.blur();a.type('316L');const q=a.blur();
  b.type('');const r=b.blur();b.writes[0].finish();await r;
  a.writes[0].reject(Error('保存失败'));await p;assert.equal(a.draft.text,'316L');
  a.writes[1].finish();await q;
  assert.equal(a.saved,'316L');assert.equal(b.saved,'');assert.equal(a.draft,null);
});
