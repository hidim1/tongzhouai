import test from 'node:test';
import assert from 'node:assert/strict';
import {currentDrawingFiles} from '../src/project-step-documents.mjs';
const files=[{name:'图.dwg',sha256:'dwg'},{name:'图.DXF',sha256:'dxf'},{name:'报告.json'}];
const record={id:'new',status:'completed',sources:{scale:{sha256:'book'}},result:{engineeringAudit:{},projectEquipment:{nodeId:'one'}},files};
const project={projectRevision:3,uploaded:false,drawing:{source:'generated',flowDraftId:'new',sha256:'dwg'},scale:{nodeId:'one',sha256:'book'}};
const read=(r=record,p=project,n='one',editing=false,rev=3)=>currentDrawingFiles(r,p,n,editing,rev);
test('全流程完成后只显示当前图纸的两种格式，采用清单后同源图纸仍可下载',()=>{
 assert.deepEqual(read(),files.slice(0,2));
 assert.deepEqual(read(record,{...project,scale:{...project.scale,sha256:'adopted',acceptedFromSha256:'book'}}),files.slice(0,2));
});
test('不展示迟到的旧图、上传图的旧版本或其他工艺节点的图纸',()=>{
 for(const r of [null,{...record,id:'older'},{...record,status:'running'},{...record,sources:null},{...record,result:{}},{...record,files:files.slice(1)}])assert.deepEqual(read(r),[]);
 for(const p of [null,{...project,uploaded:true},{...project,drawing:null},{...project,drawing:{...project.drawing,sha256:'other'}},{...project,scale:{...project.scale,nodeId:'two'}},{...project,scale:{...project.scale,sha256:'different'}}])assert.deepEqual(read(record,p),[]);
 for(const args of [['two'],['one',true],['one',false,4]])assert.deepEqual(read(record,project,...args),[]);
});
