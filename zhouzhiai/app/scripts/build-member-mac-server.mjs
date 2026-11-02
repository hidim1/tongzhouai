// Build a separate Windows client for the Mac-hosted deployment, without user data.
import fs from 'node:fs';import path from 'node:path';import os from 'node:os';
import {createRequire} from 'node:module';import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';import assert from 'node:assert/strict';
const root=path.resolve(import.meta.dirname,'..'),require=createRequire(import.meta.url);
const arb=createRequire(createRequire(require.resolve('electron-builder')).resolve('app-builder-lib'));
const asar=arb('@electron/asar'),ResEdit=arb('resedit');
const output=path.resolve(process.argv[2]);assert.ok(!fs.existsSync(output),'输出目录已存在，禁止覆盖旧安装包');
const value=name=>{const index=process.argv.indexOf(name);assert.ok(index>=0&&process.argv[index+1],name+' required');return path.resolve(process.argv[index+1]);};
const base=value('--base-unpacked'),metadata=JSON.parse(fs.readFileSync(value('--entry-metadata')));
assert.equal(metadata.bind,'192.168.10.164');assert.equal(metadata.publicOriginPlanned,'http://183.251.86.5:18443');
const deployment={origins:[metadata.publicOriginPlanned,'http://192.168.10.164:18443'],timeoutsMs:[6000,1200],checkPath:metadata.checkPath,expectedBody:metadata.expectedBody};
assert.match(deployment.checkPath,/^\/\.well-known\/zhouzhi-network-check\/[a-zA-Z0-9_-]+$/);assert.ok(deployment.expectedBody.length<256);
fs.mkdirSync(output,{recursive:true});execFileSync('/bin/cp',['-cR',base,output+'/win-unpacked']);
const source=root+'/member-client',stage=fs.mkdtempSync(path.join(os.tmpdir(),'zhouzhi-mac-client-'));
const files=require('../member-client/files.cjs');
for(const name of files){fs.mkdirSync(path.dirname(stage+'/'+name),{recursive:true});fs.copyFileSync(source+'/'+name,stage+'/'+name);}
const pkg=JSON.parse(fs.readFileSync(stage+'/package.json'));pkg.name='zhouzhi-macserver-member-client';fs.writeFileSync(stage+'/package.json',JSON.stringify(pkg,null,2));
fs.writeFileSync(stage+'/deployment.json',JSON.stringify(deployment,null,2));
const archive=output+'/win-unpacked/resources/app.asar';await asar.createPackage(stage,archive);
assert.deepEqual(asar.listPackage(archive).filter(n=>!['/companion','/companion/assets','/companion/vendor'].includes(n)).sort(),[...files,'deployment.json'].map(f=>'/'+f).sort());
for(const name of files.filter(n=>n!=='package.json'))assert.deepEqual(asar.extractFile(archive,name),fs.readFileSync(source+'/'+name));
const ico=fs.readFileSync(source+'/icon.ico');fs.writeFileSync(output+'/icon.ico',ico);fs.writeFileSync(output+'/win-unpacked/zhouzhi-crossflow-v1.ico',ico);
const icons=ResEdit.Data.IconFile.from(ico).icons.map(i=>i.data),exePath=output+'/win-unpacked/舟知.exe';
const exe=ResEdit.NtExecutable.from(fs.readFileSync(exePath),{ignoreCert:true}),resources=ResEdit.NtExecutableResource.from(exe);assert.equal(exe.newHeader.fileHeader.machine,0x8664);
for(const group of resources.entries.filter(e=>e.type===14))ResEdit.Resource.IconGroupEntry.replaceIconsForResource(resources.entries,group.id,group.lang,icons);
resources.outputResource(exe);fs.writeFileSync(exePath,Buffer.from(exe.generate()));
let installer=fs.readFileSync(source+'/installer.nsi','utf8');
installer=installer.replaceAll('Zhouzhi-V1.0-Windows-x64-Setup.exe','Zhouzhi-V1.0-MacServer-Windows-x64-Setup.exe')
 .replaceAll('Programs\\Zhouzhi','Programs\\ZhouzhiMacServer').replaceAll('Uninstall\\ZhouzhiMember','Uninstall\\ZhouzhiMacServer')
 .replaceAll('$DESKTOP\\舟知.lnk','$DESKTOP\\舟知（Mac服务）.lnk').replaceAll('$SMPROGRAMS\\舟知','$SMPROGRAMS\\舟知（Mac服务）')
 .replace('"DisplayName" "舟知"','"DisplayName" "舟知（Mac服务）"')
 .replace('安装完成后，使用管理员发放的账号、密码和单次激活码开始工作。','安装完成后，使用企业邮箱或用户名登录。公司内外网入口自动选择。')
 .replace('需要连接网络。当前为未加密内测连接，请仅在可信网络使用。','同一台电脑安装时沿用原客户端的设备授权；原云端客户端可继续保留。');
fs.writeFileSync(output+'/installer.nsi',installer);
const hash=f=>createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const manifest={prepared:true,output,asarFiles:asar.listPackage(archive).sort(),asarSha256:hash(archive),executableSha256:hash(exePath),iconSha256:hash(output+'/icon.ico'),cloudClientUntouched:true,noHistoryOrCredentialsPackaged:true,windowsNativeTest:false};
fs.writeFileSync(output+'/build-manifest.json',JSON.stringify(manifest,null,2));
fs.writeFileSync(output+'/使用说明.txt','舟知 Windows 客户端（Mac服务版）\n\n安装：运行 Zhouzhi-V1.0-MacServer-Windows-x64-Setup.exe。\n启动：使用桌面“舟知（Mac服务）”快捷方式。\n登录：使用原企业邮箱或用户名和密码。优先连接Mac公网入口，公网不可用时自动回退内网入口。\n在已使用原客户端的同一台电脑、同一 Windows 用户下安装，会沿用原设备授权，不需要重复消耗激活码。新电脑或授权不匹配时请联系管理员。\n支持记住账号密码、眼睛图标显示密码和修改密码。\n切换网络后可点击“舟知 → 刷新”重新选择入口；两个入口共用Mac服务器上的同一份数据。\n原云端版保留原快捷方式和登录会话；云端与Mac服务的数据不会自动同步。\n安装包不包含账号密码、激活码、AI密钥或历史业务资料。\n');
console.log(JSON.stringify(manifest));
