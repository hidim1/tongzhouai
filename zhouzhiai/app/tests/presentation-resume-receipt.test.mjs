import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import path from 'node:path';import os from 'node:os';
import {reservePresentationValidationReceipt} from '../server/preview-presentation.mjs';
test('repaired and resumed PPT builds reserve distinct immutable private receipts and retain previous validation',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'zhouzhi-ppt-resume-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));const build=path.join(root,'preview/presentation-build/job');await fs.mkdir(build,{recursive:true});const prior=path.join(build,'validation.json');await fs.writeFile(prior,'original-accepted-candidate');const paths=await Promise.all([reservePresentationValidationReceipt(build),reservePresentationValidationReceipt(build)]);assert.notEqual(paths[0],paths[1]);
 for(const [i,p] of paths.entries()){assert(p.startsWith(build+path.sep));assert(!p.startsWith(path.join(root,'preview/outputs')+path.sep));await fs.writeFile(p,'actual-candidate-'+i,{flag:'wx'});await assert.rejects(fs.writeFile(p,'overwrite',{flag:'wx'}),{code:'EEXIST'});assert.equal(await fs.readFile(p,'utf8'),'actual-candidate-'+i);}
 assert.equal(await fs.readFile(prior,'utf8'),'original-accepted-candidate');
});
