import {useEffect,useId,useRef,useState} from 'react';
import {Monitor,ChevronDown,X,Download,Link2,Unplug} from 'lucide-react';
import './admin-computer-control.css';
export function AdminComputerControl({selected,onSelect,disabled=false}:{selected:string;onSelect:(id:string)=>void;disabled?:boolean}){
 const [devices,setDevices]=useState<any[]>([]),[error,setError]=useState(''),[status,setStatus]=useState(''),[busy,setBusy]=useState(false),[open,setOpen]=useState(false);
 const root=useRef<HTMLDivElement>(null),trigger=useRef<HTMLButtonElement>(null),panelId=useId();
 const refresh=async()=>{const r=await fetch('/api/admin/computers',{cache:'no-store'});if(!r.ok)throw Error('电脑连接状态暂不可用');setDevices((await r.json()).devices||[]);};
 useEffect(()=>{let alive=true;const update=()=>{if(alive)void refresh().catch(()=>{});};update();const timer=setInterval(update,3000);return()=>{alive=false;clearInterval(timer);};},[]);
 useEffect(()=>{if(!open)return;const outside=(e:PointerEvent)=>{if(!root.current?.contains(e.target as Node))setOpen(false);};const escape=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.stopPropagation();setOpen(false);trigger.current?.focus();}};document.addEventListener('pointerdown',outside);document.addEventListener('keydown',escape);return()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',escape);};},[open]);
 const connect=async()=>{const bridge=(window as any).zhouzhiComputer;if(!bridge){setStatus('请打开 Windows 本机组件，登录管理员账号后连接本机。');return;}setBusy(true);setError('');try{const r=await fetch('/api/admin/computers/pairings',{method:'POST',headers:{'Content-Type':'application/json','X-Tongzhou-Client':'workspace'},body:'{}'});const p=await r.json();if(!r.ok)throw Error(p.error||'连接未完成');const device=await bridge.connect({code:p.code});await refresh();onSelect(device.id);setStatus('本机已连接，30分钟后到期；可在本机托盘随时停止。');}catch(e:any){setError(e.message||'本机连接未完成');}finally{setBusy(false);}};
 const disconnect=async()=>{setBusy(true);setError('');try{const r=await fetch('/api/admin/computers/'+encodeURIComponent(selected),{method:'DELETE',headers:{'X-Tongzhou-Client':'workspace'}});if(!r.ok)throw Error('断开未完成');onSelect('');await refresh();}catch(e:any){setError(e.message);}finally{setBusy(false);}};
 const device=devices.find(d=>d.id===selected);
 return <div className="zh-admin-computer" ref={root}>
  <button ref={trigger} type="button" className={'zh-link zh-computer-trigger'+(selected?' is-selected':'')} aria-label={selected?`电脑操控：${device?.name||'所选电脑'}`:'电脑操控'} aria-expanded={open} aria-controls={open?panelId:undefined} aria-haspopup="dialog" title={selected?`本轮目标：${device?.name||'所选电脑'}`:'选择要操作的电脑'} onClick={()=>setOpen(v=>!v)}><Monitor size={16}/><span>{selected?(device?.name||'所选电脑'):'电脑操控'}</span>{selected&&<i className={device?.online?'is-online':''} aria-label={device?.online?'已连接':'未连接'}/>}<ChevronDown size={12}/></button>
  {open&&<div id={panelId} className="zh-computer-popover" role="dialog" aria-label="电脑操控设置">
   <header><strong>电脑操控</strong><button type="button" className="zh-computer-close" aria-label="关闭电脑操控设置" onClick={()=>{setOpen(false);trigger.current?.focus();}}><X size={15}/></button></header>
   <label className="zh-computer-target">本轮目标电脑<select aria-label="本轮目标电脑" value={selected} disabled={disabled||busy} onChange={e=>onSelect(e.target.value)}><option value="">本轮不操作电脑</option>{devices.map(d=><option key={d.id} value={d.id} disabled={!d.online}>{d.name} · {d.id.slice(-6)} · {d.online?'已连接':'离线/已停止'}</option>)}</select></label>
   <div className="zh-computer-actions"><button type="button" className="zh-secondary" disabled={busy||disabled} onClick={()=>void connect()}><Link2 size={14}/>{busy?'处理中…':'连接本机'}</button>{selected&&<button type="button" className="zh-link" disabled={busy} onClick={()=>void disconnect()}><Unplug size={14}/>断开</button>}<a href="/api/admin/computers/client/windows" download><Download size={14}/>Windows 组件</a></div>
   <details className="zh-computer-help"><summary>连接说明</summary><p>每台电脑需运行 Windows 组件，并由管理员在本机确认。仅在工作模式执行操作，每轮任务固定目标电脑。</p></details>
   {selected&&!device?.online&&<p role="alert">所选电脑未连接，请在目标电脑重新连接后再发送任务。</p>}{status&&<p role="status">{status}</p>}{error&&<p className="zh-inline-error" role="alert">{error}</p>}
  </div>}
 </div>;
}
