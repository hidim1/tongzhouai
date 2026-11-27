import {instructionText} from './assistant-task-contract.mjs';
import {isNativeEdit} from './assistant-native-edit.mjs';
const number=value=>({'两':2,'二':2,'三':3,'四':4,'五':5}[value]??Number(value));
const emptyContent=f=>f&&Object.keys(f).every(k=>['title','format','body','columns','rows','presentation','workbook'].includes(k))&&!String(f.body||'').trim()&&Array.isArray(f.columns)&&!f.columns.length&&Array.isArray(f.rows)&&!f.rows.length&&f.presentation==null&&f.workbook==null;

function verifiedPresentationReference(job,rows,formats){
 if(formats.length!==1||formats[0]!=='pptx'||rows?.length!==1||job.files?.length!==1||job.checkpoint?.nextFileIndex)return false;
 const [row]=rows,[file]=job.files;
 if(row?.format!=='pptx'||row.title!==file.name||!emptyContent(row)||!/\.pptx$/i.test(file.name)||!isNativeEdit(job,file))return false;
 const proof=job.checkpoint?.contentChecks?.[file.id];
 return proof?.nativeEditVerified===true&&proof.format==='pptx'&&proof.artifactId===file.id&&proof.sourceId===file.parentId&&proof.allPagesReviewed===true&&/^[a-f0-9]{64}$/.test(proof.outputSha256||'')&&/^[a-f0-9]{64}$/.test(proof.sourceSha256||'')&&job.checkpoint.nativeEditSources?.[file.parentId]?.sha256===proof.sourceSha256;
}

// Remove only redundant, completely empty trailing placeholders when the user
// explicitly requests the exact file count and every authorized format already
// has one substantive plan. Required blank/named files still fail validation.
export function normalizeEmptyArtifactSlots(job,draft){
 const rows=draft?.files,formats=[...new Set(job.deliveryFormats||[])];
 // A sole, exact-name reference to the already rendered native edit carries
 // no build instructions. The delivery gate still rehashes source and output.
 if(Array.isArray(rows)&&verifiedPresentationReference(job,rows,formats)){
  return{draft:{...draft,files:[]},removed:[{index:0,format:'pptx',reason:'verified_native_presentation_reference'}]};
 }
 if(job.editOnly||!Array.isArray(rows)||formats.length<2)return{draft,removed:[]};
 const text=instructionText([job.message,...(job.guidance||[]).map(g=>g.message)].join('\n'));
 if(/分别|各自|每份/.test(text))return{draft,removed:[]};
 const counts=[...text.matchAll(/(?:制作|生成|交付|输出|给我|提供)\s*(?:共|总共)?\s*([两二三四五2-5])\s*(?:份|个)(?:文件|成果|附件)/g)].map(m=>number(m[1]));
 if(!counts.length||counts.some(n=>n!==formats.length)||/(?:[两二三四五2-5])\s*(?:份|个|版)\s*(?:Word|docx|Excel|xlsx|PPT|pptx|PDF|文档|工作簿|演示文稿)/i.test(text))return{draft,removed:[]};
 const empty=f=>emptyContent(f)&&formats.includes(f.format)&&!String(f.title||'').trim();
 let end=rows.length;while(end>0&&empty(rows[end-1]))end--;
 if(end===rows.length||end!==formats.length)return{draft,removed:[]};
 const keep=rows.slice(0,end);if(formats.some(format=>keep.filter(f=>f.format===format&&!empty(f)&&typeof f.title==='string'&&f.title.trim()&&(typeof f.body==='string'&&f.body.trim()||f.presentation||f.workbook)).length!==1))return{draft,removed:[]};
 return{draft:{...draft,files:keep},removed:rows.slice(end).map((f,i)=>({index:end+i,format:f.format,reason:'empty_redundant_trailing_slot_after_explicit_count_and_format_coverage'}))};
}
