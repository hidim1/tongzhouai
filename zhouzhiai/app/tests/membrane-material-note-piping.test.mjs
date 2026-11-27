import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import {resolveCasePipes} from '../shared/membrane-case-workflow.mjs';import {buildProjectEquipment} from '../server/membrane-project-equipment.mjs';
const fixture=JSON.parse(fs.readFileSync(new URL('./fixtures/auto-pipe-120m3.json',import.meta.url)));
test('UI scoped material notes and backend resolved values produce the same automatic pipes and ledger',()=>{
 for(const note of ['316L','SUS316L','SS 316L','不锈钢316L']){const d=structuredClone(fixture),n=d.processRoutes.nodes[0];n.values.F25='其他';n.notes={...n.notes,F25:note};const v={...d.values,...n.values},p=resolveCasePipes(v,n.review.values,[],n.notes),before=buildProjectEquipment(d,n);assert.equal(p.pipes.pipes.length,8,note);assert(p.pipes.pipes.every(p=>p.material==='316L'&&p.pressure==='PN25'));Object.assign(n.review.values,p.review);n.review.casePipes=p.generated;const after=buildProjectEquipment(d,n);assert.equal(before.id,after.id,note);assert.deepEqual(before.entries,after.entries);assert.equal(n.values.F25,'其他');assert.equal(n.notes.F25,note);}
});
test('unknown notes and duplex/plastic grades cannot borrow a steel wall table; local blank never falls back to global material',()=>{
 for(const note of ['', '316L待确认','316L或304','不锈钢316Ti','双相钢2205','UPVC']){const d=structuredClone(fixture),n=d.processRoutes.nodes[0];n.values.F25='其他';const p=resolveCasePipes({...d.values,...n.values},n.review.values,[],{F25:note});assert.equal(p.pipes.pipes.filter(p=>p.link.startsWith('per')).length,0,note);}
});
