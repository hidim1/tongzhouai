import {createHash} from 'node:crypto';
import {taskFailure} from './assistant-recovery.mjs';
export function inspectionVersion(cp,jobId,fileId,fingerprint){
 if(!/^[a-f0-9]{64}$/.test(fingerprint||''))throw Error('文件版本无法核对');
 const versions=cp.nativeInspectionVersions??={},prior=versions[fileId];
 if(prior&&(prior.jobId!==jobId||prior.fingerprint!==fingerprint))throw taskFailure('TASK_SOURCE_CHANGED','已读取的文件版本发生变化，已停止使用旧版本；请确认原件后重新发送任务');
 const token='iv-'+createHash('sha256').update(JSON.stringify([jobId,fileId,fingerprint])).digest('hex').slice(0,16);
 versions[fileId]={jobId,fingerprint,token};return token;
}
export function resolveInspectionVersion(cp,jobId,fileId,input){
 // Preserve legacy exact-hash validation inside the native reader/editor.
 if(typeof input!=='string'||!input.startsWith('iv-'))return input;
 const version=cp.nativeInspectionVersions?.[fileId];
 if(!version||version.jobId!==jobId||version.token!==input||!/^[a-f0-9]{64}$/.test(version.fingerprint))throw Error('该版本标记不属于本任务读取的这份文件；请重新读取结构并准确使用versionToken');
 return version.fingerprint;
}
export function assertInspectedVersion(cp,jobId,fileId,actualFingerprint){
 const version=cp.nativeInspectionVersions?.[fileId];
 if(version&&(version.jobId!==jobId||version.fingerprint!==actualFingerprint))throw taskFailure('TASK_SOURCE_CHANGED','文件与本任务已读取版本不一致，已停止交付');
}
export function failedVersionArguments(name,args){
 if(!['zhouzhi_edit_template','zhouzhi_edit_workbook','zhouzhi_read_template_text','zhouzhi_read_chart'].includes(name))return {};
 // Private diagnostic metadata only, never document text, edits or paths.
 return {arguments:{id:String(args?.id??'').slice(0,160),fingerprint:String(args?.fingerprint??'').slice(0,128)}};
}
