import fs from'node:fs';import path from'node:path';import{createHash}from'node:crypto';import{DATA}from'../config.mjs';
export const cadConfigured=()=>Boolean(process.env.ZHOUZHI_CAD_URL&&process.env.ZHOUZHI_CAD_TOKEN_FILE);
function configuration(){
 if(!cadConfigured())throw Error('图纸本机接口尚未启用');const origin=new URL(process.env.ZHOUZHI_CAD_URL);if(origin.protocol!=='http:'||origin.hostname!=='127.0.0.1'||origin.username||origin.password||origin.pathname!=='/'||origin.search||origin.hash)throw Error('图纸本机接口配置无效');
 const token=fs.readFileSync(process.env.ZHOUZHI_CAD_TOKEN_FILE,'utf8').trim();if(!/^[a-f0-9]{64}$/.test(token))throw Error('图纸本机接口凭据无效');return{origin:origin.origin,headers:{Authorization:'Bearer '+token,'X-Zhouzhi-CAD-Scope':createHash('sha256').update(path.resolve(DATA)).digest('hex')}};
}
export async function submitCad(file,{action='inspect',edits=[],requestId,timeoutMs=900000,signal,onDiagnostic}={}){
 const c=configuration(),format=path.extname(file).slice(1).toLowerCase();const call=async(url,options={})=>{const remaining=timeoutMs-(Date.now()-started);if(remaining<=0)throw Error('图纸任务尚未完成，原图已保留，可稍后重试');const r=await fetch(c.origin+url,{...options,headers:{...c.headers,...options.headers},signal:AbortSignal.any([AbortSignal.timeout(Math.max(1,Math.min(15000,remaining))),...(signal?[signal]:[])])});const value=await r.json();if(!r.ok)throw Object.assign(Error(value.error||'图纸处理未完成'),{code:value.code||'CAD_UNAVAILABLE',status:r.status});return value;};
 if(signal?.aborted)throw Error('图纸处理已取消');
 // Obtain the accepted job ID even when the caller cancels during submission.
 // Otherwise a lost POST response could leave an untracked native task running.
 const accepted=await fetch(c.origin+'/v1/jobs',{method:'POST',headers:{...c.headers,'Content-Type':'application/json'},body:JSON.stringify({action,format,data:fs.readFileSync(file).toString('base64'),edits,...(requestId?{requestId}:{})}),signal:AbortSignal.timeout(15000)});const job=await accepted.json();if(!accepted.ok)throw Object.assign(Error(job.error||'图纸处理未完成'),{code:job.code||'CAD_UNAVAILABLE'});let current=job;const started=Date.now(),diagnostics=[];let pollRecoveries=0;
 let stopping;const stop=()=>stopping??=fetch(c.origin+'/v1/jobs/'+job.id,{method:'DELETE',headers:c.headers,signal:AbortSignal.timeout(5000)}).catch(()=>{});const onAbort=()=>{void stop();};signal?.addEventListener('abort',onAbort,{once:true});if(signal?.aborted)void stop();
 try{
 while(['queued','running'].includes(current.status)){
  if(signal?.aborted||Date.now()-started>timeoutMs){await stop();throw Error(signal?.aborted?'图纸处理已取消':'图纸任务尚未完成，原图已保留，可稍后重试');}
  await new Promise(r=>setTimeout(r,400));try{current=await call('/v1/jobs/'+job.id);}catch(error){
   // Retry only a read of this accepted job after the same guarded service
   // confirms readiness. Never replay submission, weaken the storage guard,
   // or retry authentication, integrity, validation or native-process failures.
   if(error.status!==500||error.code!=='CAD_UNAVAILABLE'||pollRecoveries>=2||signal?.aborted||Date.now()-started>=timeoutMs)throw error;
   let health;try{health=await call('/v1/health');}catch{throw error;}
   if(health.ready!==true||signal?.aborted||Date.now()-started>=timeoutMs)throw error;
   const diagnostic={operation:'native_cad_poll_retry',at:new Date().toISOString(),jobId:job.id,status:error.status,code:error.code,attempt:++pollRecoveries,guardedHealthReady:true};diagnostics.push(diagnostic);onDiagnostic?.(diagnostic);
   if(signal?.aborted)throw error;
   await new Promise(r=>setTimeout(r,200));
   current=await call('/v1/jobs/'+job.id);
  }
 }
 if(signal?.aborted)throw Error('图纸处理已取消');if(current.status!=='completed')throw Object.assign(Error(current.error||'图纸处理未完成'),{code:current.errorCode||'CAD_PROCESS_FAILED'});
 const download=async name=>{if(!current.result.artifacts[name])throw Error('图纸成果不存在');const r=await fetch(c.origin+'/v1/jobs/'+job.id+'/artifacts/'+name,{headers:c.headers,signal:AbortSignal.timeout(15000)});if(!r.ok)throw Error('图纸成果读取失败');const bytes=Buffer.from(await r.arrayBuffer()),expected=current.result.artifacts[name];if(bytes.length!==expected.bytes||createHash('sha256').update(bytes).digest('hex')!==expected.sha256)throw Error('图纸成果校验失败');return bytes;};
 return{job:current,diagnostics,inspection:JSON.parse((await download('drawing.json')).toString('utf8')),download};
 }catch(error){if(['queued','running'].includes(current.status))await stop();throw error;}finally{signal?.removeEventListener('abort',onAbort);}
}
export async function extractCadDocument(file){
 const{inspection:r}=await submitCad(file);return{text:r.text,parseNote:'已读取图纸文字、图层、块及对象标识。图元数不等于设备或物料数量；外部参照、尺寸与三维实体仍须核对。'+r.notes.join(' '),cad:{stats:r.stats,truncated:r.truncated,layers:r.layers,blocks:r.blocks,textEntities:r.entities.filter(e=>e.text).map(({handle,type,layer,text,layout})=>({handle,type,layer,text,layout}))}};
}
export async function convertCad(file,target){const result=await submitCad(file);fs.writeFileSync(target,await result.download('drawing.dxf'),{mode:0o600});return result.inspection;}
