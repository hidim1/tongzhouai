// Trusted application worker. Downloaded resources are read as bytes, never imported.
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {Document,Paragraph,TextRun,Packer} from 'docx';
import JSZip from 'jszip';
const directory=process.argv[2],request=JSON.parse(fs.readFileSync(path.join(directory,'validation-input.json'),'utf8'));
const sha=b=>createHash('sha256').update(b).digest('hex');
const assert=(condition,message)=>{if(!condition)throw Error(message);};
assert(request.version===1&&request.entry.license==='Apache-2.0','invalid validation input');
const entry=request.entry;
for(const [name,meta] of Object.entries(entry.resources)){
 assert(/^(?:[a-z0-9-]+\/)*[a-zA-Z0-9_.-]+$/.test(name)&&!name.split('/').some(x=>x==='.'||x==='..'),'invalid resource');
 const p=path.join(directory,'resources',name);assert(!fs.lstatSync(p).isSymbolicLink(),'symlink');
 const bytes=fs.readFileSync(p);assert(bytes.length===meta.bytes&&sha(bytes)===meta.sha256,'fingerprint mismatch');
 if(meta.text)assert(!bytes.includes(0),'binary instructions');
}
const main=fs.readFileSync(path.join(directory,'resources/SKILL.md'),'utf8');
assert(main.startsWith('---\n')&&main.includes('\nname: '+entry.sourceName+'\n'),'invalid skill identity');
assert(/Apache License\s+Version 2\.0, January 2004/.test(fs.readFileSync(path.join(directory,'resources/LICENSE.txt'),'utf8')),'invalid license');
assert(entry.adapters.every(n=>['zhouzhi-documents','zhouzhi-presentations'].includes(n)),'unsupported adapter');
// A real synthetic Office round-trip verifies the available runtime; it is not a claim
// that arbitrary future user tasks or upstream host-only functions have been tested.
const text='隔离验证：完成12项，新增3项，合计15项；未提供负责人。';
const sample=new Document({sections:[{children:[new Paragraph({children:[new TextRun({text,color:'15374A'})]})]}]});
const buffer=await Packer.toBuffer(sample);fs.writeFileSync(path.join(directory,'synthetic-validation.docx'),buffer);
const zip=await JSZip.loadAsync(buffer);const xml=await zip.file('word/document.xml').async('string');assert(xml.includes(text)&&xml.includes('15374A'),'Office round-trip failed');
let restricted=false;try{fs.readFileSync('/etc/hosts');}catch(error){restricted=error.code==='ERR_ACCESS_DENIED';}assert(restricted,'filesystem sandbox is required');
console.log(JSON.stringify({version:1,passed:true,checks:{sourceFingerprints:true,license:true,identity:true,knownAdapter:true,syntheticDocxRoundTrip:true,filesystemRestricted:true},syntheticSha256:sha(buffer),scope:'source/package and supported-adapter validation; not proof of future task completion'}));
