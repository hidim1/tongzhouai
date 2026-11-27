import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import JSZip from 'jszip';import ExcelJS from 'exceljs';
process.env.TONGZHOU_DATA_DIR=fs.mkdtempSync(os.tmpdir()+'/zhouzhi-confirmed-cost-');process.env.TONGZHOU_NO_AUTO_CONNECT='1';
const {plainProposal}=await import('./helpers/membrane-plain-source.mjs'),{fillStepOneTemplate}=await import('../server/membrane-step-one-template.mjs'),{readScaleEvidence}=await import('../server/membrane-bom-evidence.mjs'),{writeConfirmedCost,planConfirmedCost}=await import('../server/membrane-confirmed-cost.mjs'),{readProjectPackage,worksheetPaths}=await import('../server/membrane-ledger-package.mjs');
async function fixture(){const p=await plainProposal('63'),out=await fillStepOneTemplate(fs.readFileSync(new URL('../server/templates/membrane-step-one/scale.xlsx',import.meta.url)),p.draft,'scale',{originalSheetsOnly:true}),scale=await readScaleEvidence(out.bytes),ledger=scale.projectEquipment,rows=ledger.entries.map((e,i)=>({id:'confirmed-'+i,name:e.name,spec:e.costSpec??e.model,material:e.material,brand:e.brand,unit:e.unit,quantity:e.quantity,bomSource:{ledgerKey:e.key,section:e.section}})),version={id:'test-confirmed',revision:3,bomAudit:{auditId:'audit-unit',viewId:'view-1',projectEquipment:ledger},rows};return{...p,bytes:out.bytes,ledger,version};}
test('confirmed quantities update only cost worksheet; original scale, power, operating and material XML remain byte-identical',async()=>{const f=await fixture(),row=f.version.rows.find(r=>r.name==='管路');row.quantity=11.5;row.quantityOverride={origin:'manual'};const pending=f.version.rows.find(r=>r.name==='框架');pending.quantity=null;pending.quantityOverride={origin:'manual'};const deleted=f.version.rows.find(r=>r.name==='控制系统');deleted.quantity=0;deleted.quantityOverride={origin:'manual'};const written=await writeConfirmedCost(f.bytes,f.version),a=await JSZip.loadAsync(f.bytes),b=await JSZip.loadAsync(written.bytes),paths=await worksheetPaths(a);assert.equal(paths.size,5);for(const[name,path]of paths)if(name!=='成本核算表')assert.deepEqual(await a.file(path).async('nodebuffer'),await b.file(path).async('nodebuffer'),name);const ledger=await readProjectPackage(b);assert.equal(ledger.entries.find(r=>r.name==='管路').quantity,11.5);assert.equal(ledger.entries.find(r=>r.name==='框架').quantity,null);const workbook=new ExcelJS.Workbook();await workbook.xlsx.load(written.bytes);const cost=workbook.getWorksheet('成本核算表');let core,frame,control;cost.eachRow(r=>{if(r.number===ledger.entries.find(e=>e.key===row.bomSource.ledgerKey).row)core=r.getCell(4).value;if(r.getCell(1).value==='框架')frame=r.getCell(4).value;if(r.getCell(1).value==='控制系统')control=r.getCell(4).value;});assert.equal(core,11.5);assert.equal(frame,null);assert.equal(control,undefined);assert.equal(ledger.engineeringApproved,false);});
test('AI reads final list and template columns; source values survive omitted, reordered or invented IDs without guessing quantities',async()=>{const f=await fixture();const seen=[];const plan=await planConfirmedCost({id:'unit-ai-cost',version:f.version,askAI:async(id,prompt,schema,images,progress,effort,{tools})=>{for(const name of ['read_confirmed_list','read_cost_table_layout']){seen.push(name);await tools.execute(name,{},name);}return{rowIds:['invented',f.version.rows[0].id,f.version.rows[0].id],issues:[]};}});assert.equal(seen.length,2);assert.deepEqual(plan.rows.map(r=>r.quantity),f.version.rows.map(r=>r.quantity));assert.equal(plan.rejected.length,1);assert(plan.omitted.length>0);await assert.rejects(planConfirmedCost({id:'no-tools',version:f.version,askAI:async()=>({rowIds:[],issues:[]})}),/实际读取/);});
test('another edited list cannot be written as an already confirmed snapshot',async()=>{const f=await fixture(),rows=structuredClone(f.version.rows);rows[0].quantity=123;await assert.rejects(writeConfirmedCost(f.bytes,f.version,{rows}),/最终确认版本/);f.version.rows[0].quantity=-1;await assert.rejects(writeConfirmedCost(f.bytes,f.version),/非负数/);});

test('only a transient mapping timeout gets one bounded read-only retry against the same list',async()=>{
 const version={id:'v',revision:5,rows:[{id:'r1',name:'阀门',quantity:null}]};
 const timeout=()=>Object.assign(Error('超时'),{code:'AI_TASK_TIMEOUT'});
 for(const mode of ['success','missing-read','repeat-timeout','cancelled','stale','other-error']){
  let attempts=0,sourceChecks=0,oldTools,stopped=false;
  const events=[];
  const plan=planConfirmedCost({
   id:'retry-test',version,onReceipt:e=>events.push(e),cancelled:()=>stopped,
   beforeRetry:()=>{sourceChecks++;if(mode==='stale')throw Error('项目已修改');},
   askAI:async(id,prompt,schema,images,progress,effort,{tools,timeoutMs})=>{
    attempts++;
    if(attempts===1){
     oldTools=tools;
     for(const tool of tools.definitions)await tools.execute(tool.name,{},'first');
     if(mode==='cancelled')stopped=true;
     if(mode==='other-error')throw Error('未授权');
     throw timeout();
    }
    assert(timeoutMs<=45000&&timeoutMs>0);
    await assert.rejects(oldTools.execute('read_confirmed_list',{},'late'),/已停止/);
    if(mode==='repeat-timeout')throw timeout();
    await tools.execute('read_cost_table_layout',{},'second');
    if(mode!=='missing-read')await tools.execute('read_confirmed_list',{},'second');
    return{rowIds:['r1'],issues:[]};
   }
  });
  if(mode==='success'){
   const result=await plan;assert.equal(result.rows[0].quantity,null);
   const reads=events.filter(e=>e.operation==='read_confirmed_list');
   assert.equal(reads.length,2);assert.equal(reads[0].sha256,reads[1].sha256);
  }else{
   await assert.rejects(plan,{'missing-read':/实际读取/,'repeat-timeout':/超时/,cancelled:/超时/,stale:/项目已修改/,'other-error':/未授权/}[mode]);
  }
  assert.equal(attempts,['stale','cancelled','other-error'].includes(mode)?1:2);
  assert.equal(sourceChecks,['cancelled','other-error'].includes(mode)?0:1);
  assert.equal(events.filter(e=>e.operation==='verify_confirmed_cost_mapping').length,mode==='success'?1:0);
 }
});

test('格式错误只重读一次；格式仍错、第二次少读或清单过期均不采用',async()=>{
 const version={id:'approved',revision:8,rows:[{id:'v1',name:'阀门',quantity:null}]};
 for(const outcome of ['fixed','invalid','skipped','changed']){
  let attempts=0,checked=0;const events=[];
  const plan=planConfirmedCost({id:'format-test',version,onReceipt:event=>events.push(event),
   beforeRetry:()=>{checked++;if(outcome==='changed')throw Error('清单已修改');},
   askAI:async(id,prompt,schema,images,progress,effort,options)=>{
    attempts++;
    if(attempts===2){assert.match(prompt,/上次回复格式无效/);assert.ok(options.timeoutMs<=90000);}
    for(const tool of options.tools.definitions){
     if(attempts===2&&outcome==='skipped'&&tool.name==='read_confirmed_list')continue;
     await options.tools.execute(tool.name,{},String(attempts));
    }
    if(attempts===1||outcome==='invalid')throw Object.assign(Error('格式无效'),{code:'AI_RESULT_FORMAT'});
    return {rowIds:['v1'],issues:[]};
   }});
  if(outcome==='fixed'){assert.equal((await plan).rows[0].quantity,null);}
  else await assert.rejects(plan,{invalid:/格式无效/,skipped:/实际读取/,changed:/清单已修改/}[outcome]);
  assert.equal(checked,1);assert.equal(attempts,outcome==='changed'?1:2);
  assert.equal(events.some(e=>e.operation==='verify_confirmed_cost_mapping'),outcome==='fixed');
 }
});
