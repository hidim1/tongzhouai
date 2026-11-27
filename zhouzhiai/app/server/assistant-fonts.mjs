import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {PYTHON} from './config.mjs';

// Only new assistant Word/PDF output opts in. Existing originals are untouched.
export async function assistantDocumentFonts(title,body,{cancelled=()=>false}={}){
 if(cancelled())throw Error('已停止任务');
 const text=title+'\n'+body,family='Zhouzhi Sans '+createHash('sha256').update(text).digest('hex').slice(0,16);
 const data=await new Promise((resolve,reject)=>{
  const child=spawn(PYTHON,[fileURLToPath(new URL('./assistant-font-subset.py',import.meta.url))],{stdio:['pipe','pipe','pipe']}),chunks=[];let size=0,settled=false;
  const done=error=>{if(settled)return;settled=true;clearTimeout(timer);clearInterval(poll);error?reject(error):resolve(Buffer.concat(chunks));};
  const timer=setTimeout(()=>{child.kill('SIGKILL');done(Error('文档字体准备超时，文件未交付'));},30000),poll=setInterval(()=>{if(cancelled()){child.kill('SIGKILL');done(Error('已停止任务'));}},100);
  child.stdout.on('data',b=>{size+=b.length;chunks.push(b);if(size>20*1024*1024){child.kill('SIGKILL');done(Error('文档字体过大，文件未交付'));}});child.stderr.on('data',()=>{});
  child.on('error',()=>done(Error('文档字体服务不可用')));child.on('close',code=>done(code||!size?Error('文档字体准备失败，文件未交付'):null));child.stdin.on('error',()=>{});child.stdin.end(JSON.stringify({text,family}));
 });
 if(cancelled())throw Error('已停止任务');
 return {fontFamily:family,embeddedFonts:[{name:family,data}],fontProof:{embeddedFontBytes:data.length,embeddedFontVersion:1,embeddedFontSha256:createHash('sha256').update(data).digest('hex')}};
}
