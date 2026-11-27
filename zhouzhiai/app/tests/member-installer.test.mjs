import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {macServiceInstaller} from '../scripts/member-installer.mjs';
const template=fs.readFileSync(new URL('../member-client/installer.nsi',import.meta.url),'utf8');
const legacy=fs.readFileSync(new URL('../member-client/legacy-cloud-uninstall.nsh',import.meta.url),'utf8');

test('only the Mac-service installer opts into cloud-client removal; new and legacy registrations stay distinct',()=>{
 const mac=macServiceInstaller(template);
 assert.ok(mac.startsWith('!define ZHOUZHI_REMOVE_CLOUD_CLIENT\n'));
 assert.equal(template.includes('!define ZHOUZHI_REMOVE_CLOUD_CLIENT'),false);
 assert.match(mac,/InstallDir "\$LOCALAPPDATA\\Programs\\ZhouzhiMacServer"/);
 assert.match(mac,/WriteRegStr HKCU "[^\n]+Uninstall\\ZhouzhiMacServer"/);
 assert.ok(mac.indexOf('Call RemoveLegacyCloudClient')<mac.indexOf('File /r "win-unpacked/*"'));
 assert.ok(mac.indexOf('SetCompressor')<mac.indexOf('!include "legacy-cloud-uninstall.nsh"'),'compression must be selected before the System plugin is embedded');
 assert.match(mac,/卸载已登记的旧云端客户端/);assert.doesNotMatch(mac,/原云端客户端可继续保留/);
 assert.match(legacy,/StrCpy \$LegacyCloudDir "\$LOCALAPPDATA\\Programs\\Zhouzhi"/);
 assert.doesNotMatch(legacy,/DeleteRegKey[^\n]+ZhouzhiMacServer|RMDir \/r/);
 assert.throws(()=>macServiceInstaller('unrecognized template'),/迁移入口/);
});
test('legacy removal validates publisher, name and exact executable path; no arbitrary registry command or global process kill',()=>{
 for(const gate of ['StrCmp $LegacyCloudName "舟知" 0 cloud_unknown','StrCmp $LegacyCloudPublisher "同舟纵横" 0 cloud_unknown','IfFileExists "$LegacyCloudDir\\Uninstall.exe" 0 cloud_unknown'])assert.ok(legacy.includes(gate));
 assert.match(legacy,/CreateFileW/);assert.match(legacy,/StrCmp \$LegacyCloudHandle -1 cloud_running/);
 assert.doesNotMatch(legacy,/taskkill|Stop-Process|ExecWait ['"]\$LegacyCloudCommand/i);
 const commands=legacy.split('\n').filter(line=>line.trim().startsWith('ExecWait'));
 assert.equal(commands.length,1);assert.ok(commands[0].includes('$LegacyCloudDir\\Uninstall.exe'));assert.ok(commands[0].includes('/S _?=$LegacyCloudDir'));
 assert.match(legacy,/StrCmp \$LegacyCloudExit 0 0 cloud_uninstall_failed/);
 assert.match(legacy,/IfFileExists "\$LegacyCloudDir\\舟知.exe" cloud_uninstall_failed/);
 assert.ok(legacy.indexOf('Call PreserveLegacyCloudAuthorization')<legacy.indexOf('ExecWait'));
 assert.match(legacy,/cloud_uninstall_failed:\n  Call RestoreLegacyCloudAuthorization/);
});
test('encrypted activation context is backed up as a pair and profile data is never deleted or reset',()=>{
 for(const file of ['installation.enc','Local State','remembered-login.enc'])assert.ok(legacy.includes(file));
 assert.match(legacy,/ZhouzhiUpgradeBackup/);
 assert.doesNotMatch(legacy,/Delete[^\n]+\$APPDATA|RMDir[^\n]+\$APPDATA|activationHash|randomBytes|passwordHash/);
 assert.match(template,/AppData\/舟知 installation identity is retained/);
});
