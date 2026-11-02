import {createHash} from'node:crypto';
export const artifactNames=new Set(['drawing.dwg','drawing.dxf','drawing.json']);
export const maxDrawingBytes=30*1024*1024;
export function cadError(code,message,status=400){return Object.assign(Error(message),{code,status});}
export function validateRequest(value){
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!['action','format','data','edits','requestId'].includes(k)))throw cadError('CAD_INVALID_REQUEST','图纸任务参数无效');
 const{action,format,data,edits=[]}=value;
 if(!['inspect','replace_text'].includes(action)||!['dwg','dxf'].includes(format)||typeof data!=='string'||data.length>Math.ceil(maxDrawingBytes/3)*4||!/^[A-Za-z0-9+/]*={0,2}$/.test(data))throw cadError('CAD_INVALID_REQUEST','图纸任务格式无效');
 const bytes=Buffer.from(data,'base64');if(!bytes.length||bytes.length>maxDrawingBytes||bytes.toString('base64')!==data)throw cadError('CAD_INVALID_FILE','图纸文件无效或超过30MB');
 const header=bytes.subarray(0,2048).toString('latin1');if(format==='dwg'?!/^AC10\d{2}/.test(header):!(/SECTION/.test(header)||header.startsWith('AutoCAD Binary DXF')))throw cadError('CAD_INVALID_FILE','文件内容与图纸格式不一致');
 if(!Array.isArray(edits)||edits.length>200||action==='inspect'&&edits.length||action==='replace_text'&&!edits.length)throw cadError('CAD_INVALID_EDIT','图纸修改要求无效');
 const seen=new Set();for(const e of edits){if(!e||Object.keys(e).sort().join(',')!=='expected,handle,replacement'||typeof e.handle!=='string'||!/^[A-Fa-f0-9]{1,16}$/.test(e.handle)||typeof e.expected!=='string'||typeof e.replacement!=='string'||!e.replacement||e.expected.length>16000||e.replacement.length>16000||/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(e.replacement)||[...e.replacement].some(c=>c.codePointAt(0)>65535)||seen.has(e.handle.toUpperCase()))throw cadError('CAD_INVALID_EDIT','仅支持指定文字对象、核对旧文字后另存修改版');seen.add(e.handle.toUpperCase());}
 if(value.requestId!==undefined&&(typeof value.requestId!=='string'||!/^[a-zA-Z0-9_-]{1,100}$/.test(value.requestId)))throw cadError('CAD_INVALID_REQUEST','图纸任务标识无效');
 return{action,format,bytes,edits,requestId:value.requestId,sourceHash:createHash('sha256').update(bytes).digest('hex')};
}
// AutoCAD's script reader can use a legacy code page. Emit ASCII only, with
// Unicode characters assembled in the isolated Unicode LISP engine.
export function lispString(value){
 const parts=[];let ascii='';const flush=()=>{if(ascii){parts.push('"'+ascii.replace(/\\/g,'\\\\').replace(/"/g,'\\"').replace(/\n/g,'\\n').replace(/\r/g,'\\r').replace(/\t/g,'\\t')+'"');ascii='';}};
 for(const c of String(value)){const code=c.codePointAt(0);if(code>65535)throw cadError('CAD_UNSUPPORTED_TEXT','图纸接口暂不支持该扩展字符');if(code>127){flush();parts.push('(chr '+code+')');}else ascii+=c;}flush();return parts.length>1?'(strcat '+parts.join(' ')+')':parts[0]||'""';
}
export function parseInspection(text){
 const rows=text.trim().split(/\r?\n/).filter(Boolean).map(l=>JSON.parse(l));if(rows.some(r=>r.error))throw cadError(rows.find(r=>r.error).error,'图纸内容处理未完成',422);
 const drawing=rows.find(r=>r.kind==='drawing'),end=rows.find(r=>r.kind==='complete');if(!drawing||!end)throw cadError('CAD_INCOMPLETE_RESULT','图纸处理未完整返回',502);
 const layers=rows.filter(r=>r.kind==='layer'),blocks=rows.filter(r=>r.kind==='block'),entities=rows.filter(r=>r.kind==='entity'),texts=entities.filter(r=>typeof r.text==='string'&&r.text.trim());
 return{version:1,drawing,layers,blocks,entities,text:texts.map(r=>r.text).join('\n'),stats:{entities:drawing.entityCount,extracted:entities.length,textItems:texts.length,layers:layers.length,blockDefinitions:blocks.length},truncated:!!end.truncated,notes:['图元与块数量不等于设备或采购数量。',...(end.truncated?['图元明细达到本次读取上限，不能声称完整审查。']:[]),...(blocks.some(b=>b.external)?['含外部参照，未交付的外部文件不属于本次已核对资料。']:[])]};
}
