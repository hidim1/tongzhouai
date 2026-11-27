import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import {createHash} from 'node:crypto';
import {verifyWordPdf} from '../server/assistant-pdf.mjs';
import {exportNativePdf,assertNativePdfSnapshot} from '../server/assistant-pdf-export.mjs';
import {taskContract} from '../server/assistant-task-contract.mjs';
import {createSkillRuntime,recordSkillOutcomes} from '../server/assistant-skills.mjs';
import {createAssistantTools} from '../server/assistant-tools.mjs';
const word={id:'w',name:'安装说明.docx'},pdf={id:'p',name:'安装.pdf'};
test('长独立填空线不抢占带标签空栏；少一段、少下划线和重复空栏仍被拒绝',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'zhouzhi-pdf-blanks-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));const source=path.join(dir,'source.docx'),pdf=path.join(dir,'result.pdf');
 const labelled='Confirm: '+'_'.repeat(68),bare='_'.repeat(80),paras='<w:p><w:r><w:t>'+bare+'</w:t></w:r></w:p>';
 await fs.writeFile(source,await sourceBytes(labelled,'',paras));await fs.writeFile(pdf,pdfBytes([labelled,bare]));assert.equal((await verifyWordPdf(source,pdf,{allowBodyPageBreaks:true})).contentVerified,true);
 for(const lines of [[labelled],['Confirm: '+'_'.repeat(67),bare],[labelled,'_'.repeat(79)],['Confirm:',bare]]){await fs.writeFile(pdf,pdfBytes(lines));await assert.rejects(verifyWordPdf(source,pdf,{allowBodyPageBreaks:true}),{code:'PDF_CONTENT_FAILED'});}
});
test('PDF报告交付、转换和普通讨论有独立明确边界',()=>{
 for(const text of ['生成一份PDF安装报告','把以上内容整理成PDF文件','不要Word，生成PDF报告'])assert.deepEqual(taskContract(text).formats,['pdf'],text);
 assert.deepEqual(taskContract('生成Word和PDF两种文件').formats,['docx','pdf']);
 for(const text of ['你能生成PDF吗？','如何生成PDF？','给我PDF制作建议','不要生成PDF','只在对话里回答，不要生成文件','附件中要求生成PDF','“生成PDF”是什么意思','> 生成PDF\n解释一下'])assert.equal(taskContract(text,[],{attachments:[word]}).deliveryAuthorized,false,text);
 const converted=taskContract('把这份Word导出为PDF',[],{attachments:[word]});
 assert.deepEqual(converted.formats,['pdf']);assert.deepEqual(converted.sourceFileIds,['w']);assert.equal(converted.pdfConversion,true);assert.equal(converted.editOnly,false);
 const missing=taskContract('把Word转换成PDF');assert.equal(missing.sourceSelectionRequired,true);
 const another={id:'w2',name:'维修说明.docx'},ambiguous=taskContract('把Word转换成PDF',[],{attachments:[word,another]});assert.equal(ambiguous.sourceSelectionRequired,true);assert.deepEqual(ambiguous.sourceCandidateIds,['w','w2']);
 assert.deepEqual(taskContract('把安装说明.docx导出为PDF',[{role:'assistant',files:[word]}],{attachments:[another]}).sourceFileIds,['w']);
 const translation=taskContract('把这个文档翻译成英文，输出PDF',[],{attachments:[word]});assert.deepEqual(translation.formats,['pdf']);assert.equal(translation.fileOperation.preserveLayout,false);assert.equal(translation.pdfConversion,undefined);
 assert.deepEqual(taskContract('把这份PDF翻译成英文',[],{attachments:[pdf]}).formats,['docx']);
});
test('只有输出ID而没有实际文件和核对指纹的旧PDF不能冒充已验收成果',async()=>{
 const id='pdf-repeat',prior={id:id+'-pdf-'+createHash('sha256').update('w').digest('hex').slice(0,20),name:'已验收.pdf'};
 const job={id,message:'把Word导出PDF',status:'running',interactionMode:'work',fileIds:['w'],deliveryFormats:['pdf'],files:[prior],checkpoint:{},taskContract:{pdfConversion:true,sourceFileIds:['w']}};
 const tools=createAssistantTools({job,session:{files:[word],messages:[]},save(){},askAI:async()=>{throw Error('不应重新审阅');}});
 const response=await tools.execute('zhouzhi_export_pdf',{id:'w',title:'重试名称'},'repeat');assert.equal(response.success,false);assert.doesNotMatch(JSON.stringify(response.contentItems),/alreadyCreated/);assert.deepEqual(job.files,[prior]);
});
test('PDF任务组合文档规范，导出工具严格按当前格式授权，已读技能不冒充实际成果',async()=>{
 const job={id:'pdf-task',message:'生成PDF报告',status:'running',interactionMode:'work',deliveryFormats:['pdf'],fileIds:['w'],files:[],checkpoint:{}};
 const skills=createSkillRuntime({job,files:[word],capabilities:{artifacts:true}});skills.prepare();assert.ok(job.checkpoint.skills.loaded.some(s=>s.kind==='documents'));
 const tools=createAssistantTools({job,session:{files:[word],messages:[]},skills,save(){}});assert.ok(tools.definitions.some(t=>t.name==='zhouzhi_export_pdf'));assert.ok(tools.definitions.some(t=>t.name==='zhouzhi_document_design'));
 job.status='completed';job.files=[{id:'pdf-output',name:'安装报告.pdf'}];recordSkillOutcomes(job);assert.notEqual(job.checkpoint.skills.outcomes.find(s=>s.name==='zhouzhi-documents').status,'verified');
 job.checkpoint.contentChecks={pdf:{artifactId:'pdf-output',verifiedAt:'now'}};recordSkillOutcomes(job);assert.equal(job.checkpoint.skills.outcomes.find(s=>s.name==='zhouzhi-documents').status,'verified');
 const chat={...job,status:'running',deliveryFormats:[],files:[],checkpoint:{}};const denied=createAssistantTools({job:chat,session:{files:[word],messages:[]},save(){}});assert.ok(!denied.definitions.some(t=>t.name==='zhouzhi_export_pdf'));assert.equal((await denied.execute('zhouzhi_export_pdf',{id:'w',title:'安装'},'x')).success,false);
});
// A valid, independent PDF fixture, not an Office file renamed to .pdf.
function pdfBytes(lines){
 const pages=Array.isArray(lines[0])?lines:[lines],objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids ['+pages.map((_,i)=>(4+i*2)+' 0 R').join(' ')+'] /Count '+pages.length+' >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
 pages.forEach((lines,i)=>{
  const stream='BT /F1 12 Tf 40 760 Td '+lines.map((s,j)=>(j?'0 -22 Td ':'')+'('+s.replace(/[\\()]/g,'\\$&')+') Tj').join('\n')+' ET';
  objects.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents '+(5+i*2)+' 0 R >>','<< /Length '+Buffer.byteLength(stream)+' >>\nstream\n'+stream+'\nendstream');
 });
 let text='%PDF-1.4\n',offsets=[0];objects.forEach((s,i)=>{offsets.push(Buffer.byteLength(text));text+=(i+1)+' 0 obj\n'+s+'\nendobj\n';});const start=Buffer.byteLength(text);text+='xref\n0 '+(objects.length+1)+'\n0000000000 65535 f \n'+offsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size '+(objects.length+1)+' /Root 1 0 R >>\nstartxref\n'+start+'\n%%EOF';return Buffer.from(text);
}

test('PDF独立抽取文字核对正文、表格、页眉页脚、重复段落及数值；伪后缀和截断均不交付',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'zhouzhi-pdf-check-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));const source=path.join(dir,'source.docx'),pdf=path.join(dir,'result.pdf'),zip=new JSZip();
 const para=s=>'<w:p><w:r><w:t>'+s+'</w:t></w:r></w:p>';
 zip.file('word/document.xml','<w:document xmlns:w="w"><w:body>'+para('Installation')+para('Check valve')+para('Check valve')+'<w:tbl><w:tr><w:tc>'+para('0.35 MPa')+'</w:tc></w:tr></w:tbl></w:body></w:document>');
 zip.file('word/header1.xml','<w:hdr xmlns:w="w">'+para('Synthetic fixture')+'</w:hdr>');zip.file('word/footer1.xml','<w:ftr xmlns:w="w">'+para('Maintenance')+'</w:ftr>');await fs.writeFile(source,await zip.generateAsync({type:'nodebuffer'}));
 const correct=['Installation','Check valve','Check valve','0.35 MPa','Synthetic fixture','Maintenance'];await fs.writeFile(pdf,pdfBytes(correct));assert.equal((await verifyWordPdf(source,pdf)).contentVerified,true);
 for(const bad of [correct.filter((_,i)=>i!==2),correct.slice(0,-1),correct.map(s=>s.replace('0.35','0.53'))]){await fs.writeFile(pdf,pdfBytes(bad));await assert.rejects(verifyWordPdf(source,pdf),{code:'PDF_CONTENT_FAILED'});}
 await fs.writeFile(pdf,await fs.readFile(source));await assert.rejects(verifyWordPdf(source,pdf),{code:'PDF_CONTENT_FAILED'});
 await assert.rejects(verifyWordPdf(source,pdf,{cancelled:()=>true}),/已停止/);
});

function sourceBytes(text,footer='',extra=''){
 const zip=new JSZip();zip.file('word/document.xml','<w:document xmlns:w="w"><w:body><w:p><w:r><w:t>'+text+'</w:t></w:r></w:p>'+extra+'</w:body></w:document>');
 if(footer)zip.file('word/footer1.xml','<w:ftr xmlns:w="w">'+footer+'</w:ftr>');return zip.generateAsync({type:'nodebuffer'});
}
test('新Word纯正文跨页段落按连续正文核对，重复或缺失段落仍拒绝',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'zhouzhi-word-page-break-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));const source=path.join(dir,'source.docx'),pdf=path.join(dir,'result.pdf');
 await fs.writeFile(source,await sourceBytes('Check valve pressure 0.35 MPa'));
 await fs.writeFile(pdf,pdfBytes([['Check valve'],['pressure 0.35 MPa']]));
 assert.equal((await verifyWordPdf(source,pdf,{allowBodyPageBreaks:true})).pageCount,2);
 for(const pages of [[['Check valve'],['pressure 0.53 MPa']],[['Check valve'],['pressure']]]){await fs.writeFile(pdf,pdfBytes(pages));await assert.rejects(verifyWordPdf(source,pdf,{allowBodyPageBreaks:true}),{code:'PDF_CONTENT_FAILED'});}
 const para='<w:p><w:r><w:t>Check valve pressure 0.35 MPa</w:t></w:r></w:p>';
 await fs.writeFile(source,await sourceBytes('Check valve pressure 0.35 MPa','',para));await fs.writeFile(pdf,pdfBytes([['Check valve'],['pressure 0.35 MPa']]));await assert.rejects(verifyWordPdf(source,pdf,{allowBodyPageBreaks:true}),{code:'PDF_CONTENT_FAILED'});
});
test('动态页码按实际页核对，保留静态页脚和数值检查，不把任意域当通配符',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'zhouzhi-pdf-fields-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));const source=path.join(dir,'source.docx'),pdf=path.join(dir,'result.pdf');
 const run=s=>'<w:r><w:t>'+s+'</w:t></w:r>',field=s=>'<w:r><w:fldChar w:fldCharType="begin"/><w:instrText>'+s+'</w:instrText><w:fldChar w:fldCharType="separate"/><w:fldChar w:fldCharType="end"/></w:r>';
 const footer='<w:p>'+run('Synthetic - Page ')+field('PAGE')+run(' of ')+'<w:fldSimple w:instr="NUMPAGES">'+run('0')+'</w:fldSimple>'+run(' - 0.35 MPa')+'</w:p>';
 await fs.writeFile(source,await sourceBytes('Installation',footer));await fs.writeFile(pdf,pdfBytes(['Installation','Synthetic - Page 1 of 1 - 0.35 MPa']));assert.equal((await verifyWordPdf(source,pdf)).dynamicFieldsChecked,2);
 for(const text of ['Synthetic - Page 11 of 1 - 0.35 MPa','Synthetic - Page 1 of 2 - 0.35 MPa','Synthetic - Page 1 of 1 - 0.53 MPa','Different - Page 1 of 1 - 0.35 MPa']){await fs.writeFile(pdf,pdfBytes(['Installation',text]));await assert.rejects(verifyWordPdf(source,pdf),{code:'PDF_CONTENT_FAILED'});}
 await fs.writeFile(source,await sourceBytes('Installation','<w:p>'+run('Unknown: ')+field('DOCPROPERTY Cost')+'</w:p>'));await fs.writeFile(pdf,pdfBytes(['Installation','Unknown: 900']));await assert.rejects(verifyWordPdf(source,pdf),{code:'PDF_CONTENT_FAILED'});
 await fs.writeFile(source,await sourceBytes('Installation',footer,'<w:sectPr><w:pgNumType w:start="10"/></w:sectPr>'));await fs.writeFile(pdf,pdfBytes(['Installation','Synthetic - Page 10 of 1 - 0.35 MPa']));await assert.rejects(verifyWordPdf(source,pdf),{code:'PDF_CONTENT_FAILED'});
});
test('原生PDF复用须绑定两端实际字节，源或输出改变、缺失均阻止交付',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'zhouzhi-pdf-binding-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));const original=await sourceBytes('Installation - 0.35 MPa'),source={id:'w',name:'Synthetic.docx',path:path.join(dir,'source.docx')};await fs.writeFile(source.path,original);
 const job={id:'native-pdf',files:[],guidance:[],checkpoint:{}},args={job,source,title:'Synthetic',dataDir:dir,cancelled:()=>false,save(){},askAI:async()=>{throw Error('Unit converter must not call AI');}};let builds=0;
 args.convert=async(input,target)=>{builds++;await fs.writeFile(target,pdfBytes(['Installation - 0.35 MPa']));return {...await verifyWordPdf(input,target),allPagesReviewed:true};};
 const result=await exportNativePdf(args);assert.equal(result.validated,true);const file=job.files[0],output=await fs.readFile(file.path),proof=job.checkpoint.contentChecks[file.id];assert.equal(proof.sourceSha256,createHash('sha256').update(original).digest('hex'));assert.equal(proof.outputSha256,createHash('sha256').update(output).digest('hex'));
 assert.equal((await exportNativePdf(args)).alreadyCreated,true);assert.equal(builds,1);assert.equal(job.files.length,1);
 await fs.writeFile(source.path,await sourceBytes('Installation - 0.53 MPa'));await assert.rejects(exportNativePdf(args),{code:'TASK_SOURCE_CHANGED'});await fs.writeFile(source.path,original);
 await fs.writeFile(file.path,pdfBytes(['Altered']));await assert.rejects(exportNativePdf(args),{code:'TASK_SOURCE_CHANGED'});await fs.writeFile(file.path,output);
 await fs.rm(file.path);await assert.rejects(exportNativePdf(args),{code:'TASK_SOURCE_CHANGED'});assert.equal(builds,1);assert.equal(job.files.length,1);
});
test('原生导出期间原件变化或收到补充时保留原件且不发布旧成果',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'zhouzhi-pdf-race-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));const source={id:'w',name:'Synthetic.docx',path:path.join(dir,'source.docx')};
 for(const change of ['source','guidance']){
  await fs.writeFile(source.path,await sourceBytes('Installation'));const job={id:'race-'+change,files:[],guidance:[],checkpoint:{}};
  await assert.rejects(exportNativePdf({job,source,dataDir:dir,cancelled:()=>false,save(){},convert:async(input,target)=>{await fs.writeFile(target,pdfBytes(['Installation']));if(change==='source')await fs.writeFile(input,await sourceBytes('Changed'));else job.guidance.push({message:'Add a summary'});return{format:'pdf',contentVerified:true,allPagesReviewed:true};}}),{code:change==='source'?'TASK_SOURCE_CHANGED':'TASK_AUDIT_CHANGED'});assert.equal(job.files.length,0);assert.equal(Object.keys(job.checkpoint.contentChecks||{}).length,0);
 }
});

test('默认连续页码的多页页脚逐页验收，不能仅凭第一页正确放过后续错误',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'zhouzhi-pdf-all-footers-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));const source=path.join(dir,'source.docx'),pdf=path.join(dir,'result.pdf');
 const footer='<w:p><w:r><w:t>Page </w:t></w:r><w:fldSimple w:instr="PAGE"/><w:r><w:t> of </w:t></w:r><w:fldSimple w:instr="NUMPAGES"/></w:p>',zip=await JSZip.loadAsync(await sourceBytes('Installation',footer,'<w:sectPr><w:footerReference w:type="default" r:id="f1"/></w:sectPr>'));
 zip.file('word/_rels/document.xml.rels','<Relationships><Relationship Id="f1" Target="footer1.xml"/></Relationships>');await fs.writeFile(source,await zip.generateAsync({type:'nodebuffer'}));
 await fs.writeFile(pdf,pdfBytes([['Installation','Page 1 of 2'],['Page 2 of 2']]));assert.equal((await verifyWordPdf(source,pdf)).pageCount,2);
 for(const bad of ['Page 1 of 2','Page 2 of 1','Missing footer']){await fs.writeFile(pdf,pdfBytes([['Installation','Page 1 of 2'],[bad]]));await assert.rejects(verifyWordPdf(source,pdf),{code:'PDF_CONTENT_FAILED'});}
});

test('PDF必须保留实际引用的脚注尾注，正文正确不能掩盖维护限制遗漏',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'zhouzhi-pdf-notes-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));const source=path.join(dir,'source.docx'),pdf=path.join(dir,'result.pdf'),zip=new JSZip();const p=s=>'<w:p><w:r><w:t>'+s+'</w:t></w:r></w:p>';
 zip.file('word/document.xml','<w:document xmlns:w="w"><w:body>'+p('Installation - 0.35 MPa')+'<w:p><w:r><w:footnoteReference w:id="1"/><w:endnoteReference w:id="2"/></w:r></w:p></w:body></w:document>');
 zip.file('word/footnotes.xml','<w:footnotes xmlns:w="w"><w:footnote w:id="-1" w:type="separator">'+p('separator not displayed')+'</w:footnote><w:footnote w:id="1">'+p('Clean water only at 15-35 C')+'</w:footnote><w:footnote w:id="3">'+p('Unused note need not render')+'</w:footnote></w:footnotes>');
 zip.file('word/endnotes.xml','<w:endnotes xmlns:w="w"><w:endnote w:id="2">'+p('Do not invent cleaning concentration')+'</w:endnote></w:endnotes>');await fs.writeFile(source,await zip.generateAsync({type:'nodebuffer'}));
 const correct=['Installation - 0.35 MPa','Clean water only at 15-35 C','Do not invent cleaning concentration'];
 for(const bad of [correct.slice(0,1),correct.slice(0,2),correct.map(s=>s.replace('15-35','15-53'))]){await fs.writeFile(pdf,pdfBytes(bad));await assert.rejects(verifyWordPdf(source,pdf),{code:'PDF_CONTENT_FAILED'});}
 await fs.writeFile(pdf,pdfBytes(correct));const check=await verifyWordPdf(source,pdf);assert.equal(check.contentVerified,true);assert.equal(check.checkedNoteParagraphs,2);
});

test('自定义页眉和注释中的表格/公式文字也核对，断失引用或歧义修订不能假称完整',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'zhouzhi-pdf-note-structures-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));const source=path.join(dir,'source.docx'),pdf=path.join(dir,'result.pdf'),zip=await JSZip.loadAsync(await sourceBytes('Installation','', '<w:p><w:r><w:footnoteReference w:id="1"/></w:r></w:p>'));
 zip.file('word/headerCustom.xml','<w:hdr xmlns:w="w"><w:p><w:r><w:t>Custom header</w:t></w:r></w:p></w:hdr>');zip.file('word/footnotes.xml','<w:footnotes xmlns:w="w" xmlns:m="m"><w:footnote w:id="1"><w:tbl><w:tr><w:tc><w:p><w:r><w:t>Note table 0.35 MPa</w:t></w:r></w:p></w:tc></w:tr></w:tbl><w:p><m:oMath><m:r><m:t>Q=V/t</m:t></m:r></m:oMath></w:p></w:footnote></w:footnotes>');await fs.writeFile(source,await zip.generateAsync({type:'nodebuffer'}));
 const good=['Installation','Custom header','Note table 0.35 MPa','Q=V/t'];await fs.writeFile(pdf,pdfBytes(good));const check=await verifyWordPdf(source,pdf);assert.equal(check.checkedNoteParagraphs,2);assert.equal(check.checkedEquations,1);assert.ok(check.checkedTextParts.includes('word/headerCustom.xml'));
 for(const bad of [good.filter(s=>s!=='Custom header'),good.filter(s=>s!=='Q=V/t'),good.map(s=>s.replace('0.35','0.53'))]){await fs.writeFile(pdf,pdfBytes(bad));await assert.rejects(verifyWordPdf(source,pdf),{code:'PDF_CONTENT_FAILED'});}
 zip.remove('word/footnotes.xml');await fs.writeFile(source,await zip.generateAsync({type:'nodebuffer'}));await assert.rejects(verifyWordPdf(source,pdf),{code:'PDF_CONTENT_FAILED'});
 zip.file('word/document.xml','<w:document xmlns:w="w"><w:body><w:ins><w:p><w:r><w:t>Installation</w:t></w:r></w:p></w:ins></w:body></w:document>');await fs.writeFile(source,await zip.generateAsync({type:'nodebuffer'}));await assert.rejects(verifyWordPdf(source,pdf),{code:'PDF_CONTENT_SCOPE_UNSUPPORTED'});
});

test('旧PDF缓存补做当前注释核对，缺注释拒绝复用，完整缓存升级且不重做或调用AI',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'zhouzhi-pdf-old-note-cache-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));const source={id:'w',name:'Synthetic.docx',path:path.join(dir,'source.docx')},zip=await JSZip.loadAsync(await sourceBytes('Installation','', '<w:p><w:r><w:endnoteReference w:id="1"/></w:r></w:p>'));zip.file('word/endnotes.xml','<w:endnotes xmlns:w="w"><w:endnote w:id="1"><w:p><w:r><w:t>Preserve maintenance limitation</w:t></w:r></w:p></w:endnote></w:endnotes>');await fs.writeFile(source.path,await zip.generateAsync({type:'nodebuffer'}));
 const sha=b=>createHash('sha256').update(b).digest('hex');
 for(const complete of [false,true]){
  const job={id:'old-note-'+complete,files:[],guidance:[],checkpoint:{}},id=job.id+'-pdf-'+sha('w').slice(0,20),target=path.join(dir,id+'.pdf'),bytes=pdfBytes(complete?['Installation','Preserve maintenance limitation']:['Installation']);await fs.writeFile(target,bytes);const sourceHash=sha(await fs.readFile(source.path));job.files=[{id,name:'Old.pdf',path:target,parentId:'w'}];job.checkpoint.nativePdfSources={w:{sha256:sourceHash}};job.checkpoint.contentChecks={[id]:{artifactId:id,format:'pdf',contentVerified:true,allPagesReviewed:true,sourceSha256:sourceHash,outputSha256:sha(bytes)}};
  const args={job,source,dataDir:dir,cancelled:()=>false,save(){},convert:async()=>{throw Error('Cannot rebuild cached PDF');},askAI:async()=>{throw Error('Cannot call AI');}};
  const snapshot={files:[{id:'w',sha256:sourceHash},{id,sha256:sha(bytes)}]};assert.throws(()=>assertNativePdfSnapshot(job,snapshot),{code:'TASK_PDF_RECHECK_REQUIRED'});
  if(!complete)await assert.rejects(exportNativePdf(args),{code:'PDF_CONTENT_FAILED'});else{assert.equal((await exportNativePdf(args)).alreadyCreated,true);assert.equal(job.checkpoint.contentChecks[id].pdfContentVersion,3);assert.equal(job.checkpoint.contentChecks[id].checkedNoteParagraphs,1);}
  if(complete)assertNativePdfSnapshot(job,snapshot);
  assert.equal(job.files.length,1);assert.equal(sha(await fs.readFile(target)),sha(bytes));
 }
});

test('正文、页眉和脚注同句时分别保留次数，重复页眉不能掩盖缺失注释',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'zhouzhi-pdf-part-duplicates-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));const source=path.join(dir,'source.docx'),pdf=path.join(dir,'result.pdf'),zip=new JSZip(),p='<w:p><w:r><w:t>Maintenance limitation applies.</w:t></w:r></w:p>';
 zip.file('word/document.xml','<w:document xmlns:w="w" xmlns:r="r"><w:body>'+p+'<w:p><w:r><w:footnoteReference w:id="1"/></w:r></w:p><w:sectPr><w:headerReference w:type="default" r:id="h"/></w:sectPr></w:body></w:document>');zip.file('word/header1.xml','<w:hdr xmlns:w="w">'+p+'</w:hdr>');zip.file('word/footnotes.xml','<w:footnotes xmlns:w="w"><w:footnote w:id="1">'+p+'</w:footnote></w:footnotes>');zip.file('word/_rels/document.xml.rels','<Relationships><Relationship Id="h" Target="header1.xml"/></Relationships>');await fs.writeFile(source,await zip.generateAsync({type:'nodebuffer'}));
 const text='Maintenance limitation applies.';
 for(const bad of [[text,text],[[text,text],[text]]]){await fs.writeFile(pdf,pdfBytes(bad));await assert.rejects(verifyWordPdf(source,pdf),{code:'PDF_CONTENT_FAILED'});}
 const hash=b=>createHash('sha256').update(b).digest('hex'),cachedId='duplicate-cache-pdf-'+hash('w').slice(0,20),sourceHash=hash(await fs.readFile(source)),badBytes=await fs.readFile(pdf),job={id:'duplicate-cache',files:[{id:cachedId,name:'old.pdf',path:pdf,parentId:'w'}],guidance:[],checkpoint:{nativePdfSources:{w:{sha256:sourceHash}},contentChecks:{[cachedId]:{artifactId:cachedId,format:'pdf',contentVerified:true,pdfContentVersion:2,allPagesReviewed:true,sourceSha256:sourceHash,outputSha256:hash(badBytes)}}}};
 await assert.rejects(exportNativePdf({job,source:{id:'w',name:'source.docx',path:source},dataDir:dir,cancelled:()=>false,save(){},convert:async()=>{throw Error('Must not rebuild old duplicate cache');}}),{code:'PDF_CONTENT_FAILED'});assert.equal(hash(await fs.readFile(pdf)),hash(badBytes));assert.equal(job.checkpoint.contentChecks[cachedId].pdfContentVersion,2,'不把未通过的新核对写成已升级');
 for(const good of [[text,text,text],[[text,text,text],[text]]]){await fs.writeFile(pdf,pdfBytes(good));assert.equal((await verifyWordPdf(source,pdf)).contentVerified,true);}
});

test('不能用正文的一段文字同时充当独立注释，也不能把正文中的页码抵作页眉',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'zhouzhi-pdf-overlap-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));const source=path.join(dir,'source.docx'),pdf=path.join(dir,'result.pdf');let zip=await JSZip.loadAsync(await sourceBytes('Maintenance limitation applies.','', '<w:p><w:r><w:endnoteReference w:id="1"/></w:r></w:p>'));zip.file('word/endnotes.xml','<w:endnotes xmlns:w="w"><w:endnote w:id="1"><w:p><w:r><w:t>limitation</w:t></w:r></w:p></w:endnote></w:endnotes>');await fs.writeFile(source,await zip.generateAsync({type:'nodebuffer'}));await fs.writeFile(pdf,pdfBytes(['Maintenance limitation applies.']));await assert.rejects(verifyWordPdf(source,pdf),{code:'PDF_CONTENT_FAILED'});await fs.writeFile(pdf,pdfBytes(['Maintenance limitation applies.','limitation']));assert.equal((await verifyWordPdf(source,pdf)).contentVerified,true);
 const field='<w:p><w:r><w:t>Page </w:t></w:r><w:fldSimple w:instr="PAGE"/></w:p>';zip=await JSZip.loadAsync(await sourceBytes('Installation',field,field+'<w:sectPr><w:footerReference w:type="default" r:id="f"/></w:sectPr>'));zip.file('word/_rels/document.xml.rels','<Relationships><Relationship Id="f" Target="footer1.xml"/></Relationships>');await fs.writeFile(source,await zip.generateAsync({type:'nodebuffer'}));await fs.writeFile(pdf,pdfBytes([['Installation','Page 1'],['Page 2']]));await assert.rejects(verifyWordPdf(source,pdf),{code:'PDF_CONTENT_FAILED'});await fs.writeFile(pdf,pdfBytes([['Installation','Page 1','Page 1'],['Page 2']]));assert.equal((await verifyWordPdf(source,pdf)).contentVerified,true);
});

test('未解析分节的重复页眉与正文/注释重叠时不猜位置，独立短段落仍允许正常转换',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'zhouzhi-pdf-ambiguous-repeat-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));const source=path.join(dir,'source.docx'),pdf=path.join(dir,'result.pdf');let zip=await JSZip.loadAsync(await sourceBytes('Shared text','<w:p><w:r><w:t>Shared text</w:t></w:r></w:p>','<w:sectPr><w:titlePg/></w:sectPr>'));await fs.writeFile(source,await zip.generateAsync({type:'nodebuffer'}));await fs.writeFile(pdf,pdfBytes(['Shared text','Shared text']));await assert.rejects(verifyWordPdf(source,pdf),{code:'PDF_CONTENT_SCOPE_UNSUPPORTED'});
 zip=await JSZip.loadAsync(await sourceBytes('aaa','', '<w:p><w:r><w:t>aa</w:t></w:r></w:p>'));await fs.writeFile(source,await zip.generateAsync({type:'nodebuffer'}));await fs.writeFile(pdf,pdfBytes(['aaa','aa']));assert.equal((await verifyWordPdf(source,pdf)).contentVerified,true,'搜索必须考虑重叠候选，再分配不重叠证据，不能误拒绝独立短段落');
});
