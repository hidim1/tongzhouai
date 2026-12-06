import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {configurationSources, planReferenceWithAI, referenceScopeIssues} from '../server/membrane-flow-reference.mjs';
import {createReferenceDxf, verifyReferenceReadback} from '../server/membrane-flow-reference-cad.mjs';
import {buildProjectEquipment} from '../server/membrane-project-equipment.mjs';
import {fillStepOneTemplate} from '../server/membrane-step-one-template.mjs';
import {readFlowSources} from '../server/membrane-flow-plan.mjs';

const fresh = () => JSON.parse(fs.readFileSync(new URL('./fixtures/membrane-control-export-project.json', import.meta.url))).stepOne.draft;

test('仅支持资料已核实的三种控制方式', () => {
  for (const mode of ['工控机全自动', '触摸屏全自动', '触摸屏半自动', '手动加变频', '全手动', '其他', '自动', '非自动', '不是全自动']) {
    const facts = [{document: 'scale', key: 'C20', value: mode, usable: true}];
    const issue = referenceScopeIssues({primary: 'scale', facts, engineering: []}).find(i => i.key === 'C20');
    if (['工控机全自动', '触摸屏全自动', '触摸屏半自动'].includes(mode)) {
      assert.equal(issue, undefined);
    } else {
      assert.equal(issue.category, 'capability');
      assert.match(issue.message, /保持不变/);
    }
  }
});

test('触摸屏半自动设备明细保持输入，手动切换阀和压力传感器使用实际类型及位号', () => {
  const draft = fresh();
  draft.values.C20 = '触摸屏半自动';
  const before = structuredClone(draft);
  const ledger = buildProjectEquipment(draft, draft.processRoutes.nodes[0]);
  assert.equal(ledger.profile, 'industrial-coil-batch-one-loop');
  assert.equal(ledger.context.C20, '触摸屏半自动');
  assert.equal(ledger.scopeIssue, null);
  assert(!ledger.parts.some(part => part.type === 'VP'));
  for (const [id, tag] of [['perCip', 'S1VB8101'], ['retCip', 'S1VB7101']]) {
    assert.equal(ledger.parts.find(part => part.id === id).tag, tag);
    const row = ledger.entries.find(row => row.partIds.includes(id));
    assert.match(row.name, /回清洗罐手动阀门/);
    assert.match(row.model, /^手动开关阀/);
    assert.equal(row.quantity, 1);
  }
  assert.equal(ledger.parts.find(part => part.id === 'retCV').type, 'VC');
  assert.match(ledger.entries.find(row => row.partIds.includes('retCV')).model, /手动调节阀.*实际通径待确认/);
  for (const id of ['feedPI', 'filterPI', 'memInPI', 'memOutPI']) {
    assert.equal(ledger.parts.find(part => part.id === id).type, 'PIT');
    assert.equal(ledger.entries.find(row => row.partIds.includes(id)).name, '压力传感器');
  }
  assert.equal(ledger.entries.find(row => row.partIds.includes('cipSelect')).material, '316L');
  for (const id of ['cipTank', 'cipLevel']) {
    assert.equal(ledger.entries.find(row => row.partIds.includes(id)).material, '', id);
  }
  assert.deepEqual(draft, before);
  assert.equal(ledger.design.cores, 3);
  assert.equal(ledger.design.shells, 4);
  assert.equal(ledger.engineeringApproved, false);
});

test('半自动控制由两表事实贯穿 AI 规划、CAD 属性与拓扑核对', async () => {
  const draft = fresh();
  const node = draft.processRoutes.nodes[0];
  draft.values.C20 = '触摸屏半自动';
  const files = [];
  for (const kind of ['proposal', 'scale']) {
    const template = fs.readFileSync(new URL('../server/templates/membrane-step-one/' + kind + '.xlsx', import.meta.url));
    files.push((await fillStepOneTemplate(template, draft, kind, {nodeId: node.id, originalSheetsOnly: true})).bytes);
  }
  const evidence = await readFlowSources(...files);
  for (const kind of ['proposal', 'scale']) {
    assert.equal(evidence.facts.find(f => f.document === kind && f.key === 'C20').value, '触摸屏半自动');
  }
  const plan = await planReferenceWithAI({
    id: 'semiauto-fixture',
    evidence,
    askAI: async (_id, _prompt, _schema, _files, _onPhase, _effort, {tools}) => {
      const data = await tools.execute('read_project_tables', {}, 'tables');
      assert.equal(JSON.parse(data.contentItems[0].text).controlMode.value, '触摸屏半自动');
      await tools.execute('read_cad_design_reference', {}, 'reference');
      await tools.execute('read_engineering_audit', {}, 'engineering');
      return {
        application: 'industrial-material', mode: 'batch-one-loop', cipPump: 'shared-feed', tankRole: 'cip',
        sourceIds: configurationSources(evidence).map(f => f.id),
        ruleIds: ['SCOPE', 'MODES', 'GUARD', 'CIPFILTER', 'BACKFLOW', 'TAGS', 'VERSIONS'], questions: [],
      };
    },
  });
  assert.equal(plan.controlMode, '触摸屏半自动');
  const cad = createReferenceDxf(plan, evidence);
  const readback = verifyReferenceReadback(cad.bytes, cad.manifest);
  assert(readback.passed);
  const labels=cad.bytes.toString('utf8').split(/\r?\n/);
  assert(!labels.some(line=>line.startsWith('关联位号：')));
  assert(plan.engineeringAudit.interlocks.some(i=>i.signals.some(id=>plan.nodes.find(n=>n.id===id)?.tag==='S1PIT6101')));
  assert(!labels.some(line=>line.startsWith('信号：')&&line.includes('S1VB8101')));
  assert.equal(cad.manifest.inserts.find(i => i.attrs.PART_ID === 'perCip').attrs.TAG, 'S1VB8101');
  assert.equal(cad.manifest.inserts.find(i => i.attrs.PART_ID === 'cipSelect').attrs.MATERIAL, '316L');
  assert.equal(cad.manifest.inserts.find(i => i.attrs.PART_ID === 'cipTank').attrs.MATERIAL, '待确认');
  assert.match(plan.engineeringAudit.interlocks.find(i => i.id === 'IL-03').effect, /就地/);
});
