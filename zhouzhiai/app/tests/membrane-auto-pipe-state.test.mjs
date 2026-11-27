import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import {resolveCasePipes} from '../shared/membrane-case-workflow.mjs';
const d=JSON.parse(fs.readFileSync(new URL('./fixtures/auto-pipe-120m3.json',import.meta.url))),n=d.processRoutes.nodes[0],v={...d.values,...n.values,F25:'其他'},r=n.review.values;
test('legacy automatic rows recover only exact reproducible snapshots, then clear/restore works across saved state',()=>{
 const first=resolveCasePipes(v,r,[],{F25:'SUS316L'});assert.equal(first.generated.length,8);
 const reopened=resolveCasePipes(v,first.review,[],{F25:'SUS316L'});assert.equal(reopened.generated.length,8);assert.deepEqual(reopened.pipes,first.pipes);
 const cleared=resolveCasePipes(v,reopened.review,reopened.generated,{F25:''});assert.equal(cleared.pipes.pipes.length,5);assert(!cleared.pipes.pipes.some(p=>p.link.startsWith('per')));
 const persisted=JSON.parse(JSON.stringify({values:cleared.review,casePipes:cleared.generated})),again=resolveCasePipes(v,persisted.values,persisted.casePipes,{F25:''});assert.equal(again.pipes.pipes.length,5);
 const restored=resolveCasePipes(v,again.review,again.generated,{F25:'SUS316L'});assert.equal(restored.pipes.pipes.length,8);assert(restored.pipes.pipes.filter(p=>p.link.startsWith('per')).every(p=>p.material==='316L'));
});
test('recovering lost snapshots never adopts a manual measurement, edited bore or unmarked imported pipe',()=>{
 const first=resolveCasePipes(v,r,[],{F25:'SUS316L'}),old=structuredClone(first.review),p=JSON.parse(old.pipeDetails);p.pipes[0].length='12.5';p.pipes[1].size='DN150';p.pipes[2].source='本项目人工确认管段rev1';old.pipeDetails=JSON.stringify(p);
 const recovered=resolveCasePipes(v,old,[],{F25:'SUS316L'});assert.equal(recovered.generated.length,5);for(const id of p.pipes.slice(0,3).map(p=>p.id))assert(!recovered.generated.some(p=>p.id===id));
 const changed=resolveCasePipes({...v,F14:'121'},recovered.review,recovered.generated,{F25:''});assert.equal(changed.pipes.pipes.length,3);assert.equal(changed.pipes.pipes.find(item=>item.id===p.pipes[0].id).length,'12.5');assert.equal(changed.pipes.pipes.find(item=>item.id===p.pipes[1].id).size,'DN150');assert.equal(changed.pipes.pipes.find(item=>item.id===p.pipes[2].id).source,'本项目人工确认管段rev1');
});
