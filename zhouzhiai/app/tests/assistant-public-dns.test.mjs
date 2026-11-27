import test from 'node:test';import assert from 'node:assert/strict';
import {publicLookup,dnsJsonAddresses} from '../server/assistant-public-dns.mjs';
import {publicAddress,readWebSource} from '../server/assistant-research.mjs';
const record=address=>({address,family:4}),resolver=address=>async()=>[record(address)];
test('正常公网解析直接使用；只有全为VPN占位地址时才核实真实公网地址',async()=>{
 let calls=0;const fallback=async host=>{calls++;assert.equal(host,'example.com');return[record('93.184.216.34')];};
 assert.equal((await publicLookup('example.com',{resolver:resolver('93.184.216.34'),publicAddress,fallback}))[0].address,'93.184.216.34');assert.equal(calls,0);
 const result=await publicLookup('example.com',{resolver:async()=>[record('198.18.0.3'),record('198.19.2.4')],publicAddress,fallback});assert.equal(calls,1);assert.deepEqual(result,[record('93.184.216.34')]);assert.equal(publicAddress('198.18.0.3'),false);
});
test('内网、保留地址、混合地址和本地域名不走外部重解析，更不会发网页请求',async()=>{
 for(const addresses of [[record('10.0.0.1')],[record('127.0.0.1')],[record('169.254.169.254')],[record('198.51.100.2')],[record('198.18.0.1'),record('10.0.0.1')],[record('198.18.0.1'),record('93.184.216.34')]]){
  let count=0;await assert.rejects(publicLookup('example.com',{resolver:async()=>addresses,publicAddress,fallback:async()=>{count++;return[record('93.184.216.34')];}}),/内网/);assert.equal(count,0);
 }
 for(const host of ['intranet','printer.local','service.internal','router.lan','home.home','198.18.0.1']){
  let count=0;await assert.rejects(publicLookup(host,{resolver:resolver('198.18.0.1'),publicAddress,fallback:async()=>{count++;return[record('93.184.216.34')];}}),/内网/);assert.equal(count,0);
 }
});
test('重解析结果仍须全部为真实公网地址；失败只调用一次，取消阻止后续请求',async()=>{
 for(const bad of ['10.0.0.1','198.18.0.1','127.0.0.1','169.254.169.254'])await assert.rejects(publicLookup('example.com',{resolver:resolver('198.18.0.1'),publicAddress,fallback:async()=>[record('93.184.216.34'),record(bad)]}),/内网/);
 let calls=0;await assert.rejects(publicLookup('example.com',{resolver:resolver('198.18.0.1'),publicAddress,fallback:async()=>{calls++;throw Error('unavailable');}}),/unavailable/);assert.equal(calls,1);
 let stopped=false;await assert.rejects(publicLookup('example.com',{resolver:resolver('198.18.0.1'),publicAddress,cancelled:()=>stopped,fallback:async()=>{stopped=true;return[record('93.184.216.34')];}}),/已停止/);
});
test('DNS回答须属于原问题及其CNAME链，不接收无关记录、畸形IP或不完整回答',()=>{
 const reply={Status:0,Question:[{name:'EXAMPLE.COM.',type:1}],Answer:[{name:'example.com',type:5,data:'cdn.example.net.'},{name:'cdn.example.net',type:1,data:'93.184.216.34'},{name:'unrelated.example',type:1,data:'1.1.1.1'}]};assert.deepEqual(dnsJsonAddresses(reply,'example.com'),[record('93.184.216.34')]);
 for(const bad of [{...reply,Status:3},{...reply,Question:[{name:'other.example',type:1}]},{...reply,Answer:[]},{...reply,Answer:[{name:'example.com',type:1,data:'not-an-IP'}]}])assert.throws(()=>dnsJsonAddresses(bad,'example.com'),/无法核实/);
});
test('网页连接固定到核实过的公网地址，每次重定向仍检查目标，正文仍有真实指纹',async()=>{
 let connections=0;const r=await readWebSource('https://example.com/reference',{resolver:resolver('198.18.0.1'),dnsFallback:async()=>[record('93.184.216.34')],request:async(url,addresses)=>{connections++;assert.equal(url.hostname,'example.com');assert.deepEqual(addresses,[record('93.184.216.34')]);return{html:'<html><title>Reference</title><main><p>Public source body.</p></main></html>'};}});assert.equal(connections,1);assert.match(r.text,/Public source body/);assert.match(r.fingerprint,/^[a-f0-9]{64}$/);
 let requests=0;await assert.rejects(readWebSource('https://example.com/',{resolver:async host=>[record(host==='example.com'?'198.18.0.1':'10.0.0.1')],dnsFallback:async()=>[record('93.184.216.34')],request:async()=>{requests++;return{redirect:'https://private.example/'};}}),/内网/);assert.equal(requests,1);
});
