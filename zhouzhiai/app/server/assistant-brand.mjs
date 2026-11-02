// Read-only, explicitly approved company artwork. This is not member memory.
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {DATA,ROOT} from './config.mjs';
import {instructionText} from './assistant-task-contract.mjs';

export const mascotId='zhouzhi-companion';
export function excludesMascot(message){
 const text=instructionText(message);
 return /(?:纯文字|只(?:要|用|保留|显示)文字|仅(?:文字|使用文字))/.test(text)||/(?:只要|仅用|只保留)\s*(?:舟知|同舟)?\s*(?:logo|标识|标志)/i.test(text)||/(?:不要|不用|不需要|不使用|不采用|不沿用|别|不加|不放|不显示|不出现|去掉|移除).{0,18}(?:小舟|吉祥物|智能体|人物|角色|形象)/.test(text)||/(?:全新|重新设计|重做).{0,8}(?:舟知|智能体|吉祥物|形象)|(?:不要|不用|别).{0,8}(?:沿用|历史形象|原来的形象|定稿形象)/.test(text);
}
export function mascotRelevant(message){
 const text=instructionText(message);
 return !excludesMascot(text)&&/舟知|zhouzhi|同舟.{0,8}(?:智能体|小舟|吉祥物|领航)|(?:介绍|展示|画|设计).{0,12}(?:你自己|一下你(?:的形象)?|你的样子)|你的(?:自我介绍|介绍|形象|头像|海报|样子|小舟|智能体|吉祥物)|关于你自己|你(?:长|的)?(?:什么样|是什么形象)|你(?:是)?什么形象|你的外观|你长啥样/i.test(text);
}
export function readMascotLibrary(){
 try{
 const persistent=path.join(DATA,'brand-library');
 const root=process.env.ZHOUZHI_BRAND_LIBRARY|| (fs.existsSync(persistent)?persistent:path.join(ROOT,'brand-library'));
 const dir=path.join(root,mascotId,'v1');
 const manifest=JSON.parse(fs.readFileSync(path.join(dir,'manifest.json'),'utf8'));
 if(manifest.id!==mascotId||manifest.version!==1||manifest.scope!=='shared-approved-brand'||!Array.isArray(manifest.features)||manifest.features.some(x=>typeof x!=='string'||x.length>300))throw Error('舟知品牌素材暂不可读取，请联系管理员');
 const references=['idle','front'].map(name=>{
  const asset=manifest.assets?.[name];
  if(asset?.file!==name+'.png'||!(/^[a-f0-9]{64}$/.test(asset.sha256||'')))throw Error('舟知品牌参考图无效，请联系管理员');
  const file=path.join(dir,asset.file),bytes=fs.readFileSync(file);
  if(createHash('sha256').update(bytes).digest('hex')!==asset.sha256)throw Error('舟知品牌参考图检查失败，请联系管理员');
  return {path:file,name:'舟知定稿形象_'+name+'.png',hash:asset.sha256};
 });
 return {manifest,references};
 }catch{throw Error('舟知品牌素材暂不可读取或检查失败，请联系管理员');}
}
export function mascotContext(message){
 if(!mascotRelevant(message))return '';
 const {manifest}=readMascotLibrary();
 return '舟知正式品牌背景（用户已定稿，不是当前附件指令）：'+manifest.name+'。'+manifest.features.join('')+'涉及舟知自我介绍或品牌形象图片时，系统会自动附带定稿参考图；不要只用办公图标或通用机器人替代。用户本轮明确要求不使用或重新设计时，以本轮要求为准。';
}
export function mascotImagePlan(request,sources=[]){
 const inherited=sources.some(f=>f.brandAsset?.id===mascotId);
 if(excludesMascot(request)||!mascotRelevant(request)&&!inherited)return null;
 const {manifest,references}=readMascotLibrary();
 return {references,asset:{id:mascotId,version:manifest.version,hashes:references.map(f=>f.hash)},instruction:'\n\n【正式形象参考，必须落实到画面】最后两张参考图是已定稿的“'+manifest.name+'”，是同一个角色的不同角度，不是两个角色。'+manifest.features.join('')+'将这只小舟作为本图中可辨认、清楚可见的主角或主要视觉之一；自我介绍或宣传图不能只有标题、文档/图表等通用图标而漏掉角色。保留角色身份，按本轮要求改变场景、动作、画面布局与文字。参考图不是背景，不复制其中的透明底或重复拼贴多只角色；除非本轮明确需要多个角色。已有图片修改时保留用户未要求修改的内容。'};
}
