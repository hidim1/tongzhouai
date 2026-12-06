import path from 'node:path';
import {mkdtemp,rm} from 'node:fs/promises';
import os from 'node:os';
import {recognizePages} from './assistant-ocr.mjs';
import {extractDocument} from './documents.mjs';

function nativePages(text){
 const pages=new Map();
 for(const m of (text||'').matchAll(/(?:^|\n)第(\d+)页\n([\s\S]*?)(?=\n第\d+页\n|$)/g))pages.set(Number(m[1]),m[2].trim());
 return pages;
}
export async function tenderPages(file,{askAI,id,cancelled,recognize=recognizePages}){
 let {text='',scanPages,pageCount}=file;
 const warnings=[],name=file.name;
 if(!/\.pdf$/i.test(name))return {text,pages:[],warnings};
 if(!Array.isArray(scanPages)){
  try{({text,scanPages,pageCount}=await extractDocument(file.path));}
  catch{return {text,pages:[],warnings:[name+'：无法核对 PDF 页数与扫描页，请核对原件。']};}
 }
 const pages=nativePages(text);
 if(!pages.size&&pageCount===1)pages.set(1,text);
 const buildDir=await mkdtemp(path.join(os.tmpdir(),'zhouzhi-tender-ocr-'));
 try{
  for(const page of scanPages){
   if(cancelled())throw Error('已停止解读');
   try{
    const result=await recognize(file,{startPage:page,pageCount:1},{askAI,id,buildDir,cancelled});
    const p=result.pages[0];
    const body=[p.text,...p.tables.map(table=>table.map(row=>row.join(' | ')).join('\n'))].join('\n').trim();
    if(!body||/无法辨认|无法识别|无可辨认|页面空白|空白页|无可识别|无文字/i.test(body)||p.uncertain.length){
     warnings.push(name+' 第'+page+'页：扫描内容未能可靠识别，请核对原页。');continue;
    }
    pages.set(page,[pages.get(page),body].filter(Boolean).join('\n'));
   }catch(e){
    if(cancelled())throw e;
    warnings.push(name+' 第'+page+'页：扫描页识别未完成，请核对原页。');
   }
  }
 }finally{await rm(buildDir,{recursive:true,force:true});}
 return {pages:[...pages].map(([page,text])=>({page,text})),text:[...pages.values()].filter(Boolean).join('\n')||text.replace(/第\d+页/g,'').trim(),warnings};
}
