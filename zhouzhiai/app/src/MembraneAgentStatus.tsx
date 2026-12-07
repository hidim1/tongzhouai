import {useState} from 'react';
import {api} from './api';
import './membrane-agent.css';

const titles:Record<string,string>={
  'tender-review':'招标资料解读', 'ai-estimate':'方案估算', 'bom-audit':'部件与数量核对', 'flow-draft':'工艺流程图',
  'source-backfill':'资料回填', 'cost-writeback':'成本表回填', 'scheme-documents':'投标材料',
};
const states:Record<string,string>={running:'执行中',completed:'已完成',failed:'执行失败',cancelled:'已停止',interrupted:'已中断','needs-input':'等待补充','needs-view':'等待选择视图'};

export function MembraneAgentStatus({jobs}:{jobs:any[]}) {
  const [stopping,setStopping]=useState<string|null>(null);
  const [stopError,setStopError]=useState('');
  const records=jobs.filter(j=>j.membraneAgent || titles[j.type]).slice(-6).reverse();
  const stop=async(id:string)=>{
    setStopping(id);setStopError('');
    try {await api(`/preview/jobs/${encodeURIComponent(id)}/cancel`,{});}
    catch(error) {setStopError((error as Error).message);}
    finally {setStopping(null);}
  };
  return <section className="mw-agent" aria-label="膜预算 Agent 执行状态">
    <div className="mw-agent-heading"><strong>膜预算 Agent</strong><span>读取资料 → 工具执行 → 校验与修正</span></div>
    {!records.length && <p className="mw-hint">从下方发起任务。执行过程与失败原因将在这里显示；清单采用仍由你确认。</p>}
    {stopError && <p className="zh-inline-error" role="alert">停止任务失败：{stopError}</p>}
    {records.map(job=>{
      const agent=job.membraneAgent;
      const failed=['failed','interrupted'].includes(job.status);
      return <article key={job.id} className={'mw-agent-job'+(failed?' is-failed':'')}>
        <div className="mw-agent-heading"><b>{titles[job.type]||'工程任务'}</b><span>{states[job.status]||job.status}</span>
          {job.status==='running' && <button className="zh-link" disabled={stopping!==null} onClick={()=>void stop(job.id)}>{stopping===job.id?'正在停止…':'停止任务'}</button>}
        </div>
        {job.status==='running' && <p role="status">{job.phase||agent?.phase||'正在执行任务'}</p>}
        {agent && <small>已执行 {agent.toolCalls} 次工具调用 · {agent.rounds} 轮处理</small>}
        {agent?.referenceReview && <details><summary>资料检查 · {agent.referenceReview.standardsUsed} 项准则引用 · {agent.referenceReview.pending.length} 项待确认</summary>
          <p className="mw-hint">准则需适用于本项目，引用与程序校验不代表工程审签。</p>
          {!!agent.referenceReview.pending.length && <ul>{agent.referenceReview.pending.map((item:string,index:number)=><li key={index}>{item}</li>)}</ul>}
        </details>}
        {failed && <div className="zh-inline-error" role="alert"><p>{job.error||agent?.error||'任务未完成，请检查资料后重新发起。'}</p>{(job.errorCode||agent?.errorCode)&&<small>错误编号：{job.errorCode||agent.errorCode}</small>}<p>本次未完成交付。处理上述问题后，请从对应步骤重新发起任务。</p></div>}
        {!!agent?.events?.length && <details><summary>查看执行记录</summary><ol>{agent.events.map((event:any,index:number)=><li key={index}><time>{new Date(event.at).toLocaleTimeString('zh-CN',{hour12:false,timeZone:'Asia/Taipei'})}</time> {event.phase}{event.status==='failed'?'（未完成）':''}</li>)}</ol></details>}
      </article>;
    })}
  </section>;
}
