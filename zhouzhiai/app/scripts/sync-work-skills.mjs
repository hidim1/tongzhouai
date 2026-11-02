// Explicit local import only. Never reads account configuration or contacts a cloud service.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
const home=os.homedir(),cache=path.join(home,'.codex/plugins/cache');
const primary=path.join(cache,'openai-primary-runtime');
const out=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../assistant-skills');
const definitions=[
 ['documents','26.1020.11618',path.join(primary,'documents/26.1020.11618/skills/documents'),'zhouzhi-documents','mapped','Word制作、原件修改和排版检查；不开放修订批注专用接口或外部文档连接。'],
 ['spreadsheets','26.1020.11618',path.join(primary,'spreadsheets/26.1020.11618/skills/spreadsheets'),'zhouzhi-spreadsheets','mapped','使用舟知表格计算、原件修改和生成链路；没有专用实时画布及任意脚本执行。'],
 ['presentations','26.1020.11618',path.join(primary,'presentations/26.1020.11618/skills/presentations'),'zhouzhi-presentations','mapped','使用舟知PPT规划、生成、原件修改和页面检查；不开放宿主专用画布。'],
 ['pdf','26.1020.11618',path.join(primary,'pdf/26.1020.11618/skills/pdf'),'zhouzhi-source-review','mapped','PDF读取、页面查看及OCR可用；PDF创建、表单填写和签章未开放。'],
 ['imagegen','local-installed',path.join(home,'.codex/skills/.system/imagegen'),'zhouzhi-images','mapped','静态图片生成和修改走舟知已配置的图片工具；不使用原文CLI、视频或电脑控制。'],
 ['visualize','1.0.57',path.join(cache,'openai-bundled/visualize/1.0.57/skills/visualize'),null,'stored','依赖专用交互展示宿主，完整保存但未启用。'],
 ['template-creator','26.1020.11618',path.join(primary,'template-creator/26.1020.11618/skills/template-creator'),null,'stored','依赖宿主模板技能注册及外部文档连接，完整保存但未启用。'],
];
const sha=b=>createHash('sha256').update(b).digest('hex');
const textExtensions=new Set(['.md','.txt','.py','.mjs','.cjs','.js','.json','.yaml','.yml','.html','.css','.svg']);
const bundles=[],skipped=[];
for(const [id,version,source,adapter,status,limitations] of definitions){
 // A readable host package is not automatically licensed for extraction or redistribution.
 // Keep the app-owned adapters independent of optional upstream source packages.
 if(id!=='imagegen'){skipped.push({id,reason:'upstream redistribution is restricted or not established'});continue;}
 const licenseFile=path.join(source,'LICENSE.txt');
 if(!fs.existsSync(licenseFile)||!/^Apache License\s+Version 2\.0, January 2004/.test(fs.readFileSync(licenseFile,'utf8')))throw Error('Missing verified Apache-2.0 license for '+id);
 const resources={};
 function visit(dir,relative=''){
  for(const entry of fs.readdirSync(dir,{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name))){
   const rel=relative?relative+'/'+entry.name:entry.name,p=path.join(dir,entry.name);
   if(entry.isSymbolicLink())throw Error('Refusing symlink '+id+'/'+rel);
   if(entry.isDirectory()){visit(p,rel);continue;}
   if(!entry.isFile())throw Error('Unsupported resource '+id+'/'+rel);
   const bytes=fs.readFileSync(p),target=path.join(out,'upstream',id,rel);
   if(bytes.length>2*1024*1024)throw Error('Unexpected large resource '+id+'/'+rel);
   resources[rel]={sha256:sha(bytes),bytes:bytes.length,text:textExtensions.has(path.extname(rel).toLowerCase())};
   fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,bytes,{mode:0o600});fs.chmodSync(target,0o600);
  }
 }
 visit(source);
 if(!resources['SKILL.md'])throw Error('Missing main instructions '+id);
 bundles.push({id,version,source:'local-installed-skill',adapter,status,limitations,resources});
}
fs.writeFileSync(path.join(out,'library.json'),JSON.stringify({version:1,scope:'local-installed-work-skills',excluded:['code-writing','computer-control','enterprise-connectors','video'],bundles},null,2)+'\n',{mode:0o600});
console.log(JSON.stringify({bundles:bundles.length,files:bundles.reduce((n,b)=>n+Object.keys(b.resources).length,0),mapped:bundles.filter(b=>b.status==='mapped').length,stored:bundles.filter(b=>b.status==='stored').length,skipped}));
