// Lifecycle tests mock the Office renderer. Give their returned metadata real
// isolated storage bytes so the production integrity checks still execute.
// These bytes are not an Office-fidelity fixture; real exports have separate QA.
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import test from 'node:test';
import {createAssistant as engine} from '../../server/preview-assistant.mjs';
const root=fs.mkdtempSync(path.join(os.tmpdir(),'zhouzhi-test-artifacts-'));let serial=0;test.after(()=>fs.rmSync(root,{recursive:true,force:true}));
export function storedArtifact(file){
 if(!file||! /\.(?:docx|pdf|xlsx|pptx)$/i.test(file.name||''))return file;
 if(file.path&&fs.existsSync(file.path))return file;
 const target=path.join(root,String(++serial)+path.extname(file.name));fs.writeFileSync(target,'Synthetic lifecycle storage adapter '+file.id);return{...file,path:target};
}
export function createAssistant(options){return engine({...options,...(options.artifact?{artifact:async(...args)=>storedArtifact(await options.artifact(...args))}:{})});}
