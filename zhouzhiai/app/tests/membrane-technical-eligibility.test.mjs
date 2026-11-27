import test from 'node:test';import assert from 'node:assert/strict';
import {hasCurrentQuantityAcceptance,canCompileTechnicalDraft} from '../shared/membrane-technical-eligibility.mjs';
test('技术初稿只接受当前数量采用版本，不冒充财务或工程审批',()=>{
 const v={mode:'live',status:'draft',revision:3,rows:[{quantity:null,reviewed:false}],bomAudit:{quantityAcceptance:{at:'2026-11-18T06:55:00+08:00',revision:3}}};
 assert(hasCurrentQuantityAcceptance(v));assert(canCompileTechnicalDraft(v));assert.equal(v.rows[0].quantity,null);assert.equal(v.status,'draft');
 for(const x of [null,{...v,mode:'demo'},{...v,revision:4},{...v,rows:[]},{...v,bomAudit:{}},{...v,status:'generating'}])assert.equal(canCompileTechnicalDraft(x),false);
 assert(canCompileTechnicalDraft({mode:'live',status:'reviewed'}));assert(!canCompileTechnicalDraft({mode:'demo',status:'reviewed'}));
});
