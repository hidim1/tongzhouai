import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import {assertStorageReady} from '../../deploy/macos/server-guard.mjs';
const mountPoint='/Volumes/TestExternal',volumeUUID='test-volume',dataDir=mountPoint+'/ZhouzhiServer/data',installationId='test-instance';
const config={storage:{mountPoint,volumeUUID,dataDir,installationId},environment:{TONGZHOU_DATA_DIR:dataDir}};
const info={MountPoint:mountPoint,VolumeUUID:volumeUUID,FilesystemType:'apfs',GlobalPermissionsEnabled:true,Internal:false,WritableVolume:true};
const fixture=()=>({inspect:()=>info,realpath:p=>p,stat:()=>({isDirectory:()=>true,isSymbolicLink:()=>false,uid:501,mode:0o40700}),readJSON:()=>({installationId,volumeUUID}),uid:501});
test('指定APFS外盘、路径、权限及实例标识一致才允许启动',()=>{assert.equal(assertStorageReady(config,fixture()).ready,true);});
test('外盘缺失、换盘、未启用权限或内置盘伪装均拒绝，无写入回退',()=>{
 for(const patch of [{MountPoint:'/'},{VolumeUUID:'other'},{FilesystemType:'exfat'},{GlobalPermissionsEnabled:false},{Internal:true},{WritableVolume:false}])assert.throws(()=>assertStorageReady(config,{...fixture(),inspect:()=>({...info,...patch})}));
 let checked=false;assert.throws(()=>assertStorageReady(config,{...fixture(),inspect:()=>{throw Error('missing');},stat:()=>{checked=true;}}));assert.equal(checked,false);
});
test('拒绝软链接、错误权限、错误用户、标识丢失和数据路径回退',()=>{
 assert.throws(()=>assertStorageReady(config,{...fixture(),realpath:()=>'/Users/local/data'}));
 for(const patch of [{mode:0o40755},{uid:502},{isSymbolicLink:()=>true},{isDirectory:()=>false}])assert.throws(()=>assertStorageReady(config,{...fixture(),stat:()=>({...fixture().stat(),...patch})}));
 assert.throws(()=>assertStorageReady(config,{...fixture(),readJSON:()=>({volumeUUID:'other',installationId})}));
 assert.throws(()=>assertStorageReady({...config,environment:{TONGZHOU_DATA_DIR:'/Users/local/data'}},fixture()));
});
test('运行期检查并只终止自己的子进程，不自动创建数据目录',()=>{
 const code=fs.readFileSync(new URL('../../deploy/macos/server-guard.mjs',import.meta.url),'utf8');assert.match(code,/setInterval/);assert.match(code,/child\.kill\('SIGTERM'\)/);assert.doesNotMatch(code,/mkdir(?:Sync)?\s*\(|rmSync|execFileSync\('kill'/);
});
