import test from 'node:test';
import assert from 'node:assert/strict';
import {validateUploads,uploadNameAllowed,uploadMaxBytes} from '../shared/uploads.mjs';
test('upload validation distinguishes unsupported types, cancellation, batch limits and large files before submitting',()=>{
 for(const name of ['中文.DOCX','data.xlsx','图纸.dwg','扫描.JPEG'])assert.equal(uploadNameAllowed(name),true);
 for(const name of ['manual.pdf.exe','payload','video.mp4'])assert.equal(uploadNameAllowed(name),false);
 assert.throws(()=>validateUploads([]),/先选择/);
 assert.throws(()=>validateUploads([{name:'video.mp4',size:10}]),/文件类型/);
 assert.throws(()=>validateUploads([{name:'large.pdf',size:uploadMaxBytes+1}]),/30 MB/);
 assert.throws(()=>validateUploads(Array.from({length:13},()=>({name:'a.txt',size:1}))),/12份/);
 assert.doesNotThrow(()=>validateUploads([{name:'good.pdf',size:uploadMaxBytes}]));
});
