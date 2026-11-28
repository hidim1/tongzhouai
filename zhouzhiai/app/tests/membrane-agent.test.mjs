import test from 'node:test';
import assert from 'node:assert/strict';
import {createMembraneAgent,publicMembraneAgent,membraneFailure} from '../server/membrane-agent.mjs';
import {publicAssistantJob} from '../server/preview-search.mjs';

const schema={type:'object',properties:{answer:{type:'string'}},required:['answer'],additionalProperties:false};
const result={answer:'按实际证据核对，缺项仍待确认。'};
const value=r=>JSON.parse(r.contentItems[0].text);
const plan={steps:[{title:'读取与核对',criterion:'实际读取资料，程序校验通过'}]};
function fixture(native,{id='job-test',status='running'}={}) {
  const job={id,projectId:'project-a',type:'bom-audit',status,files:[]};
  const db={jobs:[job]};let saved=0;
  const runner=createMembraneAgent({db,save:()=>saved++,askAI:native});
  return {job,db,run:(options={},task='只核对本项目资料。')=>runner.run(id+'-view-1',task,schema,[],undefined,'low',options),saved:()=>saved};
}
async function prepare(options) {
  const tools=options.tools;
  let page=0;
  do {page=value(await tools.execute('membrane_read_task',{page},'page-'+page)).nextPage;} while(page!==null);
  await tools.execute('membrane_plan',plan,'plan');
}
async function approve(options,candidate=result) {
  const r=value(await options.tools.execute('membrane_validate_result',{candidate},'validate'));
  assert.equal(r.valid,true,JSON.stringify(r));return candidate;
}

test('native Agent receives tools, uses pagination and plan, and cannot deliver before validation',async()=>{
  let count=0;
  const f=fixture(async(id,prompt,s,images,progress,effort,o)=>{
    count++;assert.equal(o.completeOnFinal,true);assert.equal(o.allowWebSearch,false);assert.equal(effort,'medium');
    assert.equal(o.responseRetry,1);assert.equal(o.formatRetry,1);
    assert.equal(o.tools.definitions.length,4);
    assert.match(o.deliveryInstructions,/工具错误/);
    await prepare(o);await o.tools.execute('membrane_calculate',{expression:'0.1+0.2'},'math');
    return approve(o);
  });
  assert.deepEqual(await f.run({},'资料'.repeat(7000)),result);
  assert.equal(count,1); // One native turn can contain many real tool exchanges.
  assert.equal(publicMembraneAgent(f.job).toolCalls,5);
  assert(f.saved()>3);
});

test('a one-shot final without evidence is rejected, next turn resumes same thread and finishes',async()=>{
  const calls=[];
  const f=fixture(async(id,prompt,s,images,progress,effort,o)=>{
    calls.push(o);
    if(calls.length===1){o.onConversation({threadId:'native-task',cwd:o.conversation.cwd,toolsSignature:'v1'});return result;}
    assert.equal(o.conversation.threadId,'native-task');assert.match(prompt,/上一轮不能交付/);
    await prepare(o);return approve(o);
  });
  assert.deepEqual(await f.run(),result);assert.equal(calls.length,2);
  assert.equal(f.job.checkpoint.membraneAgent.runs[0].rounds,2);
});

test('program validation feeds back within a tool loop; corrected candidate is rechecked',async()=>{
  let validations=0;
  const f=fixture(async(id,prompt,s,images,progress,effort,o)=>{
    await prepare(o);
    const rejected=value(await o.tools.execute('membrane_validate_result',{candidate:{answer:'虚构来源'}},'bad'));
    assert.equal(rejected.valid,false);assert.match(rejected.issues.join(),/不存在/);
    return approve(o);
  });
  assert.deepEqual(await f.run({agentValidate:r=>{validations++;if(r.answer==='虚构来源')throw Error('引用的资料不存在');}}),result);
  assert.equal(validations,3); // rejected, approved, final delivery checked again
});

test('failed domain tool gives an actionable error to model, does not count as read, and can be retried',async()=>{
  let attempts=0;
  const domain={definitions:[{name:'read_scale',inputSchema:{type:'object',properties:{},additionalProperties:false}}],execute:async()=>{
    if(++attempts===1)throw Error('规模表当前版本不一致');return {success:true,contentItems:[{type:'inputText',text:'{"rows":[]}'}]};
  }};
  const f=fixture(async(id,prompt,s,images,progress,effort,o)=>{
    await prepare(o);
    const failed=await o.tools.execute('read_scale',{},'read-bad');assert.equal(failed.success,false);assert.match(failed.contentItems[0].text,/版本不一致/);
    const rejected=value(await o.tools.execute('membrane_validate_result',{candidate:result},'before-read'));assert.equal(rejected.valid,false);
    assert(rejected.issues.some(i=>i.includes('实际读取回执')));
    await o.tools.execute('read_scale',{},'read-ok');return approve(o);
  });
  await f.run({tools:domain});assert.equal(attempts,2);
  assert.equal(f.job.checkpoint.membraneAgent.runs[0].receipts.filter(r=>r.name==='read_scale'&&r.success).length,1);
});

test('bad validation tool arguments can be corrected without permanently poisoning the run',async()=>{
  const f=fixture(async(id,prompt,s,images,progress,effort,o)=>{
    await prepare(o);
    assert.equal((await o.tools.execute('membrane_validate_result',{candidate:{answer:5}},'wrong')).success,false);
    return approve(o);
  });
  await f.run();
});

test('missing domain reads, partial input and changed final answer cannot be falsely marked complete',async()=>{
  for(const mode of ['no-domain-read','partial-task','changed-final']){
    let calls=0;
    const f=fixture(async(id,prompt,s,images,progress,effort,o)=>{
      calls++;
      if(mode==='partial-task'){
        await o.tools.execute('membrane_read_task',{page:0},'page');await o.tools.execute('membrane_plan',plan,'plan');
      }else await prepare(o);
      await o.tools.execute('membrane_validate_result',{candidate:result},'validate');
      return mode==='changed-final'?{answer:'未经校验的其他结果'}:result;
    });
    const options=mode==='no-domain-read'?{tools:{definitions:[{name:'read_view',inputSchema:{type:'object',properties:{}}}],execute:async()=>{throw Error('不应调用');}}}:{};
    await assert.rejects(f.run(options,mode==='partial-task'?'x'.repeat(13000):'task'),{code:'MEMBRANE_VALIDATION_FAILED'});
    assert.equal(calls,3);assert.equal(f.job.errorCode,'MEMBRANE_VALIDATION_FAILED');
  }
});

test('auth, quota, disconnection and timeout are reported immediately, never retried as a success',async()=>{
  for(const [error,code] of [
    [Error('请在设置中保存 Mikoto API 密钥'),'MEMBRANE_AUTH_REQUIRED'],
    [Error('429 rate limit'),'MEMBRANE_QUOTA'],
    [Error('stream disconnected before response.completed'),'MEMBRANE_CONNECTION_FAILED'],
    [Object.assign(Error('超时'),{code:'AI_TASK_TIMEOUT'}),'MEMBRANE_TIMEOUT'],
  ]){
    let calls=0;const f=fixture(async()=>{calls++;throw error;});
    await assert.rejects(f.run(),{code});assert.equal(calls,1);
    const dto=publicAssistantJob(f.job);assert.equal(dto.errorCode,code);assert.equal(dto.membraneAgent.status,'failed');
    assert.doesNotMatch(JSON.stringify(dto),/Mikoto|API|checkpoint|diagnostic/);
  }
});

test('cancellation invalidates tools, suppresses late final delivery and prevents a second turn',async()=>{
  let retained,calls=0;const f=fixture(async(id,prompt,s,images,progress,effort,o)=>{
    calls++;retained=o.tools;await prepare(o);f.job.status='cancelled';return result;
  });
  await assert.rejects(f.run(),{code:'MEMBRANE_CANCELLED'});
  await assert.rejects(retained.execute('membrane_read_task',{page:0},'late'),{code:'MEMBRANE_CANCELLED'});assert.equal(calls,1);
});

test('private checkpoints survive saving but are absent from public status including raw errors',async()=>{
  const f=fixture(async(id,prompt,s,images,progress,effort,o)=>{
    o.onConversation({threadId:'secret-thread',cwd:o.conversation.cwd});await prepare(o);return approve(o);
  });
  await f.run({},'sensitive-source');f.job.status='completed';
  const dto=publicAssistantJob(f.job);
  assert(dto.membraneAgent);assert.doesNotMatch(JSON.stringify(dto),/secret-thread|sensitive-source|threadId|cwd|receipts|checkpoint/);
  assert.match(JSON.stringify(f.job.checkpoint),/secret-thread/);
  assert.equal(dto.membraneAgent.status,'completed');
});

test('each task invocation has isolated source scope; orphan and concurrent jobs are rejected',async()=>{
  const cwd=[];let release;
  const waiting=new Promise(r=>release=r);
  const f=fixture(async(id,prompt,s,images,progress,effort,o)=>{cwd.push(o.conversation.cwd);await waiting;await prepare(o);return approve(o);});
  const pending=f.run();await assert.rejects(f.run(),{code:'MEMBRANE_TASK_BUSY'});release();await pending;await f.run();
  assert.notEqual(cwd[0],cwd[1]);
  const orphan=createMembraneAgent({db:{jobs:[]},save:()=>{},askAI:()=>assert.fail('no native call')});
  await assert.rejects(orphan.run('absent','task',schema),{code:'MEMBRANE_TASK_MISSING'});
});

test('native format failure keeps session and repairs with tools instead of falling back to a one-shot call',async()=>{
  let calls=0;
  const f=fixture(async(id,prompt,s,images,progress,effort,o)=>{
    if(++calls===1){o.onConversation({threadId:'same-thread',cwd:o.conversation.cwd});o.onResultText('bad-draft');throw Object.assign(Error('JSON'),{code:'AI_RESULT_FORMAT'});}
    assert.match(prompt,/bad-draft/);assert.equal(o.conversation.threadId,'same-thread');await prepare(o);return approve(o);
  });
  await f.run();assert.equal(calls,2);
});

test('controlled arithmetic does not execute code and error messages redact credentials and paths',async()=>{
  const f=fixture(async(id,prompt,s,images,progress,effort,o)=>{
    await prepare(o);
    assert.equal((await o.tools.execute('membrane_calculate',{expression:'process.exit()'},'unsafe')).success,false);
    const answer=value(await o.tools.execute('membrane_calculate',{expression:'0.1+0.2'},'safe'));assert.equal(answer.value,0.3);
    return approve(o);
  });
  await f.run();assert.doesNotMatch(membraneFailure(Error('ENOENT /Users/private/key sk-secretsecret')).message,/Users|secret/);
});


test('restart marks budget work interrupted without replay and exposes a specific error',async()=>{
  const {recoverInterruptedTasks}=await import('../server/assistant-startup.mjs');
  const job={id:'restart',projectId:'p',status:'running',type:'bom-audit',checkpoint:{membraneAgent:{runs:[{status:'running',events:[]}]}}};
  recoverInterruptedTasks({sessions:[],jobs:[job],images:[]});
  assert.equal(job.status,'failed');assert.equal(job.errorCode,'MEMBRANE_INTERRUPTED');
  assert.match(publicAssistantJob(job).membraneAgent.error,/从对应步骤重新发起/);
});

test('tool budget stops runaway execution rather than allowing a false completion',async()=>{
  let stopped=0;
  const job={id:'bounded',projectId:'p',status:'running',type:'bom-audit'};
  const agent=createMembraneAgent({db:{jobs:[job]},save:()=>{},cancelAI:async()=>{stopped++;},askAI:async(id,prompt,s,images,progress,effort,o)=>{
    for(let n=0;n<81;n++)await o.tools.execute('membrane_read_task',{page:0},'call-'+n);
    return result;
  }});
  await assert.rejects(agent.run(job.id,'task',schema),{code:'MEMBRANE_TOOL_LIMIT'});
  assert.equal(stopped,1);
});
