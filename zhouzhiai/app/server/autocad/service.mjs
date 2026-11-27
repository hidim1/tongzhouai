import fs from'node:fs';import path from'node:path';import http from'node:http';import{randomUUID,timingSafeEqual,createHash}from'node:crypto';import{fileURLToPath}from'node:url';
import{validateRequest,artifactNames,cadError,maxDrawingBytes}from'./protocol.mjs';import{runNativeJob,defaultCadBinary}from'./worker.mjs';
const idPattern=/^cad-[a-f0-9-]{36}$/;const publicJob=j=>({id:j.id,status:j.status,action:j.action,createdAt:j.createdAt,startedAt:j.startedAt,completedAt:j.completedAt,...(j.result?{result:j.result}:{}),...(j.error?{error:j.error,errorCode:j.errorCode}:{})});
export function createCadService({root,token,binary=defaultCadBinary,profile=path.join(root,'profile'),protectedDataRoot,storageReady=()=>{},execute=runNativeJob,capacity=12}){
 if(!/^[a-f0-9]{64}$/.test(token)||![...root].every(c=>c.codePointAt(0)<128))throw Error('Invalid private CAD configuration');storageReady();fs.mkdirSync(root,{recursive:true,mode:0o700});fs.mkdirSync(profile,{recursive:true,mode:0o700});fs.chmodSync(profile,0o700);
 const jobs=new Map();let active=null,stopping=false;const controllers=new Map();
 const dir=id=>path.join(root,id),save=j=>{storageReady();fs.writeFileSync(dir(j.id)+'/state.json.next',JSON.stringify(j),{mode:0o600});fs.renameSync(dir(j.id)+'/state.json.next',dir(j.id)+'/state.json');};
 for(const id of fs.readdirSync(root).filter(id=>idPattern.test(id))){try{const j=JSON.parse(fs.readFileSync(dir(id)+'/state.json'));if(j.id!==id)continue;if(['queued','running'].includes(j.status)){j.status='failed';j.errorCode='CAD_INTERRUPTED';j.error='本机服务重启，图纸任务未完成；原图已保留';save(j);}jobs.set(id,j);}catch{}}
 async function drain(){
  if(stopping||active)return;const j=[...jobs.values()].find(j=>j.status==='queued');if(!j)return;active=j;const controller=new AbortController();controllers.set(j.id,controller);
  try{storageReady();j.status='running';j.startedAt=new Date().toISOString();save(j);const req=validateRequest(JSON.parse(fs.readFileSync(dir(j.id)+'/request.json')));j.result=await execute(dir(j.id),req,{binary,profile,protectedDataRoot,signal:controller.signal});if(j.status!=='cancelled'){j.status='completed';j.completedAt=new Date().toISOString();}}
  catch(e){if(j.status!=='cancelled'){j.status='failed';j.errorCode=/^CAD_[A-Z_]+$/.test(e.code||'')?e.code:'CAD_PROCESS_FAILED';j.error=j.errorCode==='CAD_EDIT_CONFLICT'?'图中文字与待修改内容不一致，请重新读取后确认':'图纸处理未完成，原图已保留，请重试或联系管理员';j.completedAt=new Date().toISOString();}}
  finally{try{save(j);}catch{stopping=true;}controllers.delete(j.id);active=null;if(!stopping)setImmediate(drain);}
 }
 const send=(res,status,value)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(value));};
 const server=http.createServer(async(req,res)=>{
  try{
   const auth=Buffer.from(String(req.headers.authorization||'')),expected=Buffer.from('Bearer '+token);if(req.headers.origin||auth.length!==expected.length||!timingSafeEqual(auth,expected)){req.resume();return send(res,401,{error:'访问未授权'});}
   if(stopping)throw cadError('CAD_UNAVAILABLE','本机图纸服务暂不可用',503);storageReady();
   const url=new URL(req.url,'http://127.0.0.1');if(req.method==='GET'&&url.pathname==='/v1/health')return send(res,200,{ready:true,capabilities:['inspect','dwg','dxf','replace_text'],active:!!active,queued:[...jobs.values()].filter(j=>j.status==='queued').length});
   const scope=String(req.headers['x-zhouzhi-cad-scope']||'');if(!/^[a-f0-9]{64}$/.test(scope))throw cadError('CAD_INVALID_SCOPE','工作区标识无效');
   if(req.method==='POST'&&url.pathname==='/v1/jobs'){
    if([...jobs.values()].filter(j=>['queued','running'].includes(j.status)).length>=capacity)throw cadError('CAD_BUSY','图纸任务较多，请稍后再试',503);
    const chunks=[];let bytes=0;for await(const chunk of req){bytes+=chunk.length;if(bytes>Math.ceil(maxDrawingBytes/3)*4+2000000)throw cadError('CAD_FILE_TOO_LARGE','图纸上传内容过大',413);chunks.push(chunk);}let body;try{body=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw cadError('CAD_INVALID_REQUEST','图纸任务内容无效');}
    const parsed=validateRequest(body),key=createHash('sha256').update(JSON.stringify([scope,parsed.sourceHash,parsed.action,parsed.edits,parsed.requestId||''])).digest('hex');const prior=[...jobs.values()].find(j=>j.scope===scope&&j.key===key&&['queued','running','completed'].includes(j.status));if(prior)return send(res,200,publicJob(prior));
    const j={id:'cad-'+randomUUID(),scope,key,sourceHash:parsed.sourceHash,action:parsed.action,status:'queued',createdAt:new Date().toISOString()};fs.mkdirSync(dir(j.id),{mode:0o700});fs.writeFileSync(dir(j.id)+'/request.json',JSON.stringify(body),{mode:0o600});jobs.set(j.id,j);save(j);send(res,202,publicJob(j));setImmediate(drain);return;
   }
   const match=url.pathname.match(/^\/v1\/jobs\/(cad-[a-f0-9-]{36})(?:\/artifacts\/([a-z.]+))?$/);const j=match&&jobs.get(match[1]);if(!j||j.scope!==scope)return send(res,404,{error:'图纸任务不存在'});
   if(req.method==='GET'&&match[2]){const name=match[2];if(j.status!=='completed'||!artifactNames.has(name)||!j.result.artifacts[name])return send(res,404,{error:'图纸成果不存在'});const file=dir(j.id)+'/'+name;if(fs.lstatSync(file).isSymbolicLink()||path.dirname(fs.realpathSync(file))!==fs.realpathSync(dir(j.id)))throw cadError('CAD_INVALID_OUTPUT','图纸成果校验失败',502);res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Length':fs.statSync(file).size,'Cache-Control':'no-store'});fs.createReadStream(file).pipe(res);return;}
   if(req.method==='GET'&&!match[2])return send(res,200,publicJob(j));
   if(req.method==='DELETE'&&!match[2]){if(['queued','running'].includes(j.status)){j.status='cancelled';j.completedAt=new Date().toISOString();save(j);controllers.get(j.id)?.abort();}return send(res,200,publicJob(j));}
   return send(res,404,{error:'接口不存在'});
  }catch(e){const validStatus=Number.isInteger(e.status)&&e.status>=400&&e.status<=599;if(!res.headersSent)send(res,validStatus?e.status:500,{error:validStatus?e.message:'图纸服务暂不可用',code:e.code||'CAD_UNAVAILABLE'});else res.destroy();}
 });
 return{server,close(){stopping=true;for(const c of controllers.values())c.abort();server.close();}};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const config=JSON.parse(fs.readFileSync(process.argv[2])),serverConfig=JSON.parse(fs.readFileSync(config.serverConfig)),{assertStorageReady}=await import(config.guardModule);const storageReady=()=>{assertStorageReady(serverConfig);if(fs.realpathSync(config.root)!==config.physicalRoot)throw Error('CAD external storage alias changed');};
 const service=createCadService({...config,token:fs.readFileSync(config.tokenFile,'utf8').trim(),storageReady});service.server.listen(config.port,'127.0.0.1',()=>console.log('舟知图纸本机接口已就绪'));const watch=setInterval(()=>{try{storageReady();}catch{console.error('图纸数据盘未就绪，停止图纸接口');service.close();clearInterval(watch);process.exitCode=75;}},5000);
 const stop=()=>{clearInterval(watch);service.close();};process.on('SIGTERM',stop);process.on('SIGINT',stop);
}
