import {useEffect,useRef,useState} from 'react';
export async function networkRequest(projectId:string,bridge:any,action:string,extra:any={}){
 if(action==='book'&&bridge.current?.pendingList)await bridge.current.pendingList;
 if(action==='book'&&bridge.current?.listError)throw Error('请先处理清单保存错误');
 if(!bridge.current)throw Error('请等待步骤一加载完成');
 const expectedRevision=await bridge.current.flush(true);
 const r=await fetch('/api/preview/projects/'+encodeURIComponent(projectId)+'/step-one/network',{method:'POST',headers:{'Content-Type':'application/json','X-Tongzhou-Client':'workspace'},body:JSON.stringify({action,expectedRevision,...extra})});
 if(!r.ok)throw Error((await r.json().catch(()=>({}))).error||'项目处理失败，请重试');
 if(!['book','dxf','dwg'].includes(action))return r.json();
 const a=document.createElement('a'),url=URL.createObjectURL(await r.blob());a.href=url;
 a.download=action==='book'?'规模计算表.xlsx':(extra.unit||'项目')+'工艺流程图.'+action;
 document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
}
export function MembraneNetwork({projectId,bridge,change,disabled,onAdopt}:any){
 const [plan,setPlan]=useState<any>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[unit,setUnit]=useState(''),[format,setFormat]=useState('dwg');
 const state=useRef<any>(null),chain=useRef(Promise.resolve()),epoch=useRef(0),pending=useRef(0);
 useEffect(()=>{epoch.current++;setPlan(null);state.current=null;setUnit('');setError('');return()=>{epoch.current++}},[change]);
 function run(action:string,changes?:any[]){
  const id=epoch.current;pending.current++;setBusy(true);
  chain.current=chain.current.then(async()=>{
   if(epoch.current!==id)return;
   setError('');
   const result=await networkRequest(projectId,bridge,action,{version:action==='review'?undefined:state.current?.version,changes,unit:action===format?unit:undefined});
   if(epoch.current!==id||!result)return;
   state.current=result;if(bridge.current)bridge.current.listError=false;setPlan(result);
   if(!result.modules.some((m:any)=>m.detail&&m.units.includes(unit)))setUnit('');
   if(action==='adopt')await onAdopt(result.accepted);
  }).catch(e=>{if(epoch.current===id){if(action==='save'&&bridge.current)bridge.current.listError=true;setError(e.message)}}).finally(()=>{if(--pending.current===0)setBusy(false)});
  if(bridge.current)bridge.current.pendingList=chain.current;
 }
 const edit=(r:any,k:string,label:string)=><input aria-label={r.section+' '+r.name+' '+label} type={k==='qty'?'number':'text'} readOnly={r.whole&&k==="qty"} title={r.whole&&k==="qty"?"整机台数请在步骤一修改":undefined} min={0} step="any" maxLength={240} placeholder="待确认" defaultValue={r[k]??''} onBlur={e=>{
  const x=e.currentTarget,v=k==='qty'?(x.value===''?null:Number(x.value)):x.value.trim();
  if(v!==r[k])run('save',[{id:r.id,[k]:v}]);
 }}/>;
 return <div className="mn-panel">
 <div className="zh-result-actions"><button className="zh-primary" disabled={busy||disabled} onClick={()=>run('review')}>核对部件与数量</button>
 <select aria-label="图纸范围" value={unit} onChange={e=>setUnit(e.target.value)}><option value="">项目工艺总图</option>{plan?.modules.filter((m:any)=>m.detail).flatMap((m:any)=>m.units.map((u:string)=><option key={u} value={u}>{m.route} · {m.type} · {u} 单机图</option>))}</select>
 <select aria-label="图纸格式" value={format} onChange={e=>setFormat(e.target.value)}><option>dwg</option><option>dxf</option></select>
 <button className="zh-secondary" disabled={busy||disabled||plan?.uploaded} onClick={()=>run(format)}>生成工艺流程图</button></div>
 {busy&&<p role="status">正在处理当前项目…</p>}{error&&<p role="alert" className="zh-inline-error">{error}</p>}
 {plan&&<><p>{new Set(plan.modules.map((m:any)=>m.route)).size} 条路线 · {plan.modules.length} 个模块 · {plan.modules.reduce((n:number,m:any)=>n+m.count,0)} 台设备 · 清单按项目合计，离开输入框自动保存。</p>
 {plan.warnings.map((s:string)=><p className="mw-hint" key={s}>{s}</p>)}
 <div className="mn-list"><table><thead><tr>{['名称','规格型号','材质','数量','单位','品牌'].map(x=><th key={x}>{x}</th>)}</tr></thead><tbody>
 {plan.rows.flatMap((r:any,i:number)=>[i===0||r.section!==plan.rows[i-1].section?<tr key={'s'+r.id}><th colSpan={6}>{r.section}</th></tr>:null,<tr key={r.id}><td>{r.name}</td><td>{edit(r,'spec','规格型号')}</td><td>{edit(r,'material','材质')}</td><td>{edit(r,'qty','数量')}</td><td>{r.unit}</td><td>{edit(r,'brand','品牌')}</td></tr>])}
 </tbody></table></div>
 <button className="zh-secondary" disabled={busy||disabled||!!error||!!plan.accepted} onClick={()=>run('adopt')}>{plan.accepted?'已采用项目清单':'使用此清单'}</button></>}
 </div>
}
