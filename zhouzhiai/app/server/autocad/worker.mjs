import fs from'node:fs';import path from'node:path';import os from'node:os';import{spawn}from'node:child_process';import{createHash}from'node:crypto';
import{drawingScript}from'./script.mjs';import{parseInspection,cadError}from'./protocol.mjs';
export const defaultCadBinary='/Applications/Autodesk/AutoCAD 2026/AutoCAD 2026.app/Contents/Helpers/AcCoreConsole.app/Contents/MacOS/AcCoreConsole';
export function cadSandbox(directory,profile,protectedDataRoot){
 const quote=p=>JSON.stringify(p),home=os.homedir(),blocked=[protectedDataRoot,'/Volumes',...['Desktop','Documents','Downloads','vibe','.ssh','.codex','Library/Application Support/ZhouzhiServer'].map(p=>path.join(home,p))];
 const allowed=[directory,profile,fs.realpathSync(directory),fs.realpathSync(profile)];
 return ['(version 1)','(allow default)',...blocked.flatMap(p=>['(deny file-read-data (subpath '+quote(p)+'))','(deny file-write* (subpath '+quote(p)+'))']),...allowed.flatMap(p=>['(allow file-read-data (subpath '+quote(p)+'))','(allow file-write* (subpath '+quote(p)+'))'])].join('\n');
}
export async function runNativeJob(directory,request,{binary=defaultCadBinary,profile,protectedDataRoot,timeoutMs=300000,signal}={}){
 const input=path.join(directory,'input.'+request.format);fs.writeFileSync(input,request.bytes,{mode:0o400,flag:'wx'});fs.mkdirSync(path.join(directory,'tmp'),{mode:0o700});
 const script=path.join(directory,'job.scr');fs.writeFileSync(script,drawingScript({directory,edits:request.edits}),{mode:0o600});const log=fs.openSync(path.join(directory,'native.log'),'w',0o600);
 let failure,child,timer,killTimer,size=0;
 const kill=error=>{failure??=error;if(child?.exitCode===null){child.kill('SIGTERM');killTimer??=setTimeout(()=>child.kill('SIGKILL'),1000);}};
 const abort=()=>kill(cadError('CAD_CANCELLED','图纸任务已取消',409));
 try{
  if(signal?.aborted)throw cadError('CAD_CANCELLED','图纸任务已取消',409);
  const args=['/i',input,'/s',script,'/l','en-US','/isolate','zhouzhi-server',profile,'/readonly'];let executable=binary;
  if(protectedDataRoot){if(process.platform!=='darwin'||!fs.realpathSync(directory).startsWith(fs.realpathSync(protectedDataRoot)+path.sep))throw Error('CAD sandbox storage mismatch');const policy=path.join(directory,'native.sb');fs.writeFileSync(policy,cadSandbox(directory,profile,protectedDataRoot),{mode:0o600});args.unshift('-f',policy,binary);executable='/usr/bin/sandbox-exec';}
  child=spawn(executable,args,{cwd:directory,env:{HOME:os.homedir(),PATH:'/usr/bin:/bin',LANG:'en_US.UTF-8',TMPDIR:path.join(directory,'tmp')},stdio:['ignore','pipe','pipe']});
  signal?.addEventListener('abort',abort,{once:true});timer=setTimeout(()=>kill(cadError('CAD_PROCESS_TIMEOUT','图纸处理超过本次执行时限，原图已保留',504)),timeoutMs);
  const capture=b=>{size+=b.length;if(size<=16*1024*1024)fs.writeSync(log,b);else kill(cadError('CAD_OUTPUT_LIMIT','图纸处理日志异常，已停止本次任务',502));};child.stdout.on('data',capture);child.stderr.on('data',capture);
  const code=await new Promise((resolve,reject)=>{child.once('error',reject);child.once('close',resolve);});if(failure)throw failure;if(code!==0)throw cadError('CAD_PROCESS_FAILED','图纸处理未完成，请检查图纸或本机服务',502);
 }finally{clearTimeout(timer);clearTimeout(killTimer);signal?.removeEventListener('abort',abort);fs.closeSync(log);}
 const resultFile=path.join(directory,'inspection.ndjson');if(!fs.existsSync(resultFile)||fs.statSync(resultFile).size>32*1024*1024)throw cadError('CAD_INCOMPLETE_RESULT','图纸解析未完整返回',502);
 const result=parseInspection(fs.readFileSync(resultFile,'utf8'));const artifacts={};
 fs.writeFileSync(path.join(directory,'drawing.json'),JSON.stringify(result),{mode:0o600});
 for(const name of['drawing.dwg','drawing.dxf','drawing.json']){const file=path.join(directory,name);if(!fs.existsSync(file)||!fs.statSync(file).isFile()||!fs.statSync(file).size)throw cadError('CAD_INCOMPLETE_RESULT','图纸成果未完整生成',502);fs.chmodSync(file,0o600);artifacts[name]={bytes:fs.statSync(file).size,sha256:createHash('sha256').update(fs.readFileSync(file)).digest('hex')};}
 return{stats:result.stats,truncated:result.truncated,notes:result.notes,artifacts};
}
