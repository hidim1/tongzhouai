import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {makeDocument} from '../server/preview-document.mjs';
import {verifyOfficeContent} from '../server/office-content.mjs';
import {officePackage,readPart,tags} from '../server/office-package.mjs';

test('文字相同仍须拒绝表格被摊平或单元格边界丢失的Word',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'zhouzhi-table-integrity-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));
 const file=path.join(dir,'agenda.docx'),body='| 环节 | 分钟 |\n| --- | --- |\n| 交接 | 2 |\n| 确认 | 8 |';
 await makeDocument('议程',body,file,{adaptiveLayout:true});
 const options={format:'docx',title:'议程',body,preserveFillBlanks:true};
 const original=await fs.readFile(file);await verifyOfficeContent(file,options);
 for(const mutation of ['flatten','merge-cells']){
  await fs.writeFile(file,original);const zip=await officePackage(file),$=await readPart(zip,'word/document.xml'),table=tags($,'tbl').first();
  if(mutation==='flatten'){const paragraphs=tags($,'p',table).toArray().map(n=>$.xml(n)).join('');table.replaceWith(paragraphs);}
  else{const cells=tags($,'tc',tags($,'tr',table).eq(1));cells.first().append(cells.eq(1).children().toArray().map(n=>$.xml(n)).join(''));cells.eq(1).remove();}
  zip.file('word/document.xml',$.xml());await fs.writeFile(file,await zip.generateAsync({type:'nodebuffer'}));
  await assert.rejects(verifyOfficeContent(file,options),{code:'OFFICE_CONTENT_FAILED'},mutation);
 }
});
