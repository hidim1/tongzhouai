import https from 'node:https';
import {isIP} from 'node:net';

// VPN fake-IP answers are routing placeholders, never approved destinations.
const fake=address=>/^198\.(?:18|19)\.\d{1,3}\.\d{1,3}$/.test(address)&&isIP(address)===4;
const name=value=>String(value).toLowerCase().replace(/\.$/,'');
const unavailable=()=>Error('公开网页地址暂时无法核实，请稍后重试或使用其他公开来源');

export function dnsJsonAddresses(body,hostname){
 if(body?.Status!==0||!Array.isArray(body.Question)||!body.Question.some(q=>q.type===1&&name(q.name)===name(hostname))||!Array.isArray(body.Answer)||body.Answer.length>64)throw unavailable();
 const allowed=new Set([name(hostname)]);
 for(let i=0;i<16;i++){let changed=false;for(const r of body.Answer)if(r.type===5&&allowed.has(name(r.name))&&!allowed.has(name(r.data))){allowed.add(name(r.data));changed=true;}if(!changed)break;}
 const addresses=body.Answer.filter(r=>r.type===1&&allowed.has(name(r.name))).map(r=>({address:String(r.data),family:4}));
 if(!addresses.length||addresses.some(r=>isIP(r.address)!==4))throw unavailable();
 return addresses;
}

function queryDns(hostname,cancelled){return new Promise((resolve,reject)=>{
 if(cancelled())return reject(Error('已停止任务'));let settled=false,bytes=0;const chunks=[];
 const finish=(error,value)=>{if(settled)return;settled=true;clearTimeout(timer);clearInterval(poll);error?reject(error):resolve(value);};
 // Bootstrap over a fixed public resolver address; normal TLS hostname and
 // certificate verification remain enabled. No source path, query or data is sent.
 const request=https.get('https://cloudflare-dns.com/dns-query?name='+encodeURIComponent(hostname)+'&type=A',{
  agent:false,headers:{Accept:'application/dns-json'},
  lookup:(_host,opts,cb)=>opts?.all?cb(null,[{address:'1.1.1.1',family:4}]):cb(null,'1.1.1.1',4),
 },response=>{
  if(response.statusCode!==200||!/^application\/(?:dns-)?json(?:;|$)/i.test(response.headers['content-type']||'')){response.resume();finish(unavailable());return;}
  response.on('data',chunk=>{bytes+=chunk.length;if(bytes>65536){request.destroy();finish(unavailable());}else chunks.push(chunk);});
  response.on('end',()=>{try{finish(null,dnsJsonAddresses(JSON.parse(Buffer.concat(chunks).toString('utf8')),hostname));}catch{finish(unavailable());}});response.on('error',()=>finish(unavailable()));
 });
 const timer=setTimeout(()=>{request.destroy();finish(unavailable());},8000),poll=setInterval(()=>{if(cancelled()){request.destroy();finish(Error('已停止任务'));}},250);
 request.on('error',()=>finish(unavailable()));
 });}

export async function publicLookup(hostname,{resolver,publicAddress,cancelled=()=>false,fallback=queryDns}){
 if(cancelled())throw Error('已停止任务');
 let addresses=await resolver(hostname,{all:true,verbatim:true});
 if(!addresses.length)throw unavailable();
 if(addresses.every(r=>fake(r.address))){
  // Do not send local names to an external resolver. Never use this path to
  // turn a private, mixed-private or literal destination into a permitted one.
  if(isIP(hostname)||!hostname.includes('.')||/(?:^|\.)(?:localhost|local|internal|lan|home|invalid|test)\.?$/i.test(hostname))throw Error('不读取内网、本机或保留地址');
  addresses=await fallback(hostname,cancelled);
 }
 if(cancelled())throw Error('已停止任务');
 if(!addresses.length||addresses.some(r=>!publicAddress(r.address)))throw Error('不读取内网、本机或保留地址');
 return addresses;
}
