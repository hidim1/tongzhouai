const fs=require('node:fs'),path=require('node:path');
const {randomBytes}=require('node:crypto');
function prepareLegacyEncryption(directory,legacyDirectory){
 if(!legacyDirectory||directory===legacyDirectory)return {restored:false};
 const legacyIdentity=path.join(legacyDirectory,'installation.enc');if(!fs.existsSync(legacyIdentity))return {restored:false};
 const targetIdentity=path.join(directory,'installation.enc');
 // An independently established profile must retain its own encrypted data.
 if(fs.existsSync(targetIdentity)&&!fs.readFileSync(targetIdentity).equals(fs.readFileSync(legacyIdentity)))return {restored:false};
 const source=JSON.parse(fs.readFileSync(path.join(legacyDirectory,'Local State'),'utf8'));
 const encryptedKey=source.os_crypt?.encrypted_key;
 if(typeof encryptedKey!=='string'||!encryptedKey)throw Error('原设备授权的加密配置不可用');
 const stateFile=path.join(directory,'Local State'),previous=fs.existsSync(stateFile)?fs.readFileSync(stateFile):null;
 const state=previous?JSON.parse(previous.toString('utf8')):{};
 if(state.os_crypt?.encrypted_key===encryptedKey)return {restored:false};
 // Electron loads this DPAPI-protected key before ready. Copy ciphertext only;
 // never export the decrypted key or change the original client's profile.
 fs.mkdirSync(directory,{recursive:true});
 if(previous)fs.writeFileSync(stateFile+'.before-authorization-repair-'+Date.now(),previous,{mode:0o600,flag:'wx'});
 state.os_crypt={...state.os_crypt,encrypted_key:encryptedKey};
 if(typeof source.os_crypt.audit_enabled==='boolean')state.os_crypt.audit_enabled=source.os_crypt.audit_enabled;
 fs.writeFileSync(stateFile+'.authorization-next',JSON.stringify(state),{mode:0o600});fs.renameSync(stateFile+'.authorization-next',stateFile);
 return {restored:true};
}
function readInstallation(directory,storage){
 const file=path.join(directory,'installation.enc');
 if(!fs.existsSync(file))return null;
 const value=storage.decryptString(fs.readFileSync(file));
 if(!/^[a-f0-9]{64}$/.test(value))throw Error('安装授权无法读取，请联系管理员。');
 return value;
}
function installationIdentity(directory,storage,{legacyDirectory}={}){
 const existing=readInstallation(directory,storage);if(existing)return existing;
 fs.mkdirSync(directory,{recursive:true});
 if(legacyDirectory&&fs.existsSync(path.join(legacyDirectory,'installation.enc'))){
  // Read the old encrypted identity without modifying the cloud client's files.
  const value=readInstallation(legacyDirectory,storage);
  fs.copyFileSync(path.join(legacyDirectory,'installation.enc'),path.join(directory,'installation.enc'),fs.constants.COPYFILE_EXCL);
  const remembered=path.join(legacyDirectory,'remembered-login.enc'),target=path.join(directory,'remembered-login.enc');
  if(fs.existsSync(remembered)&&!fs.existsSync(target))fs.copyFileSync(remembered,target,fs.constants.COPYFILE_EXCL);
  return value;
 }
 const value=randomBytes(32).toString('hex');fs.writeFileSync(path.join(directory,'installation.enc'),storage.encryptString(value),{mode:0o600,flag:'wx'});return value;
}
module.exports={installationIdentity,prepareLegacyEncryption};
