import fs from 'node:fs';
import path from 'node:path';
import {execFileSync,spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';

export function inspectVolume(mountPoint){
 const plist=execFileSync('/usr/sbin/diskutil',['info','-plist',mountPoint],{timeout:5000});
 return JSON.parse(execFileSync('/usr/bin/plutil',['-convert','json','-o','-','-'],{input:plist,encoding:'utf8',timeout:5000}));
}
export function assertStorageReady(config,{inspect=inspectVolume,realpath=fs.realpathSync,stat=fs.lstatSync,readJSON=f=>JSON.parse(fs.readFileSync(f,'utf8')),uid=process.getuid()}={}){
 const {mountPoint,volumeUUID,dataDir,installationId}=config.storage;
 if(!mountPoint?.startsWith('/Volumes/')||!volumeUUID||!installationId||!dataDir?.startsWith(mountPoint+'/'))throw Error('数据盘配置不完整');
 const info=inspect(mountPoint);
 if(info.MountPoint!==mountPoint||info.VolumeUUID!==volumeUUID||info.FilesystemType!=='apfs'||!info.GlobalPermissionsEnabled||info.Internal||!info.WritableVolume)throw Error('指定外接数据盘未就绪或权限保护未启用');
 if(realpath(mountPoint)!==mountPoint||realpath(dataDir)!==dataDir||!realpath(dataDir).startsWith(mountPoint+'/'))throw Error('数据目录不允许重定向或回退到其他磁盘');
 const item=stat(dataDir);if(!item.isDirectory()||item.isSymbolicLink()||item.uid!==uid||(item.mode&0o077)!==0)throw Error('数据目录权限不安全');
 const marker=readJSON(path.join(dataDir,'.zhouzhi-storage.json'));
 if(marker.installationId!==installationId||marker.volumeUUID!==volumeUUID)throw Error('数据目录标识不匹配，拒绝创建空数据库');
 if(config.environment.TONGZHOU_DATA_DIR!==dataDir)throw Error('服务的数据路径与受保护目录不一致');
 return {ready:true,volumeUUID,dataDir};
}
export async function runGuard(config){
 assertStorageReady(config); // No mkdir or fallback before this check.
 const child=spawn(config.node,['server/index.mjs'],{cwd:config.app,env:config.environment,stdio:'inherit'});
 let stopping=false;
 const stop=()=>{if(stopping)return;stopping=true;child.kill('SIGTERM');setTimeout(()=>child.kill('SIGKILL'),6000).unref();};
 const watcher=setInterval(()=>{try{assertStorageReady(config);}catch{console.error('舟知：指定数据盘离线或标识变化，停止服务；不会回退到内置盘。');stop();}},5000);
 process.on('SIGTERM',stop);process.on('SIGINT',stop);
 child.on('error',()=>{clearInterval(watcher);console.error('舟知：服务进程启动失败。');process.exitCode=1;});
 child.on('exit',code=>{clearInterval(watcher);process.exitCode=stopping?75:(code??1);});
 return child;
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{await runGuard(JSON.parse(fs.readFileSync(process.argv[2],'utf8')));}
 catch{console.error('舟知：外接数据盘或本机配置未就绪，拒绝启动；请检查磁盘挂载和权限。');process.exitCode=75;}
}
