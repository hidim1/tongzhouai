const http=require('node:http'),https=require('node:https');
function probe(origin,{checkPath,expectedBody},timeoutMs=3000){
 return new Promise(resolve=>{
  let done=false;const finish=value=>{if(!done){done=true;resolve(value);}};
  const url=new URL(checkPath,origin);
  const request=(url.protocol==='https:'?https:http).get(url,{headers:{'Cache-Control':'no-cache'}},response=>{
   if(response.statusCode!==200){response.resume();finish(false);return;}
   let body='';response.setEncoding('utf8');response.on('data',chunk=>{body+=chunk;if(Buffer.byteLength(body)>1024){request.destroy();finish(false);}});
   response.on('end',()=>finish(body===expectedBody));response.on('error',()=>finish(false));
  });
  request.setTimeout(timeoutMs,()=>{request.destroy();finish(false);});request.on('error',()=>finish(false));
 });
}
async function selectEndpoint(config,{probeServer=probe}={}){
 if(!Array.isArray(config.origins)||config.origins.length!==2||!config.checkPath?.startsWith('/.well-known/zhouzhi-network-check/')||typeof config.expectedBody!=='string')throw Error('工作区配置无效');
 for(const [index,origin] of config.origins.entries()){
  const url=new URL(origin);if(!['http:','https:'].includes(url.protocol)||url.origin!==origin)throw Error('工作区配置无效');
  const timeout=config.timeoutsMs?.[index]??(index===0?1200:6000);
  if(!Number.isInteger(timeout)||timeout<100||timeout>10000)throw Error('工作区配置无效');
  if(await probeServer(origin,config,timeout))return origin;
 }
 throw Error('暂时无法连接工作区，请检查网络后重试。');
}
module.exports={probe,selectEndpoint};
