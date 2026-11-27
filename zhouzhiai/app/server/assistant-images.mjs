import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {DATA,ROOT} from './config.mjs';
import {instructionText} from './assistant-task-contract.mjs';
import {assertPublicOutput} from './member-policy.mjs';
import {mascotImagePlan,mascotRelevant} from './assistant-brand.mjs';

export function imageOptOut(message){
 const clauses=instructionText(message).split(/[，,、。；;！!？?\n]/);
 return clauses.some(c=>/^(?:(?:请|本轮|现在|暂时|此次|这次|先|也|并且|同时)\s*)*(?:不要|不用|无需|不需要|不必|别|禁止|不)\s*(?:再|实际|自动|直接|调用|使用)?\s*(?:生图|画图|生成(?:任何|新的|新)?(?:图片|图像|插画|海报))\s*(?:了|吧|哈|哦)?\s*$/i.test(c.trim()));
}

export function imageIntent(message,hasImages=false){
 const text=instructionText(message);
 if(imageOptOut(text))return false;
 const officeContext=/\b(?:word|docx?|pptx?|excel|xlsx)\b|文档|演示文稿|幻灯片|工作簿|页眉|页脚|段落|正文/i.test(text);
 const visual=/图片|图像|配图|插画|海报|效果图|概念图|示意图|流程图|产品图|宣传图|渲染图|介绍图|设计图|结构图|草图|照片|头像|壁纸|封面|形象|标志|logo|image|picture|illustration|poster|photo|(?:张|幅)图(?:$|\s|的|上|里|中)/i;
 const action=/(?:画(?!面|布|质|框|风)|绘制|生图|生成|制作|设计|修改|调整|替换|改成|改为|改一下|改下|换成|换为|换个|换一下|去掉|移除|重绘|调亮|调暗|调暖|调冷|放大|缩小|裁剪)|\b(?:draw|generate|create|design|make|edit|change|render|illustrate)\b/i;
 const delivery=/(?:给我|给我们|发我|发给我|我(?:想要|需要|要)|(?:^|请|麻烦|帮我|再|先)(?:来|整|出|做)(?:一|两|几|张|幅|个))|\b(?:give|send|show)\s+me\b/i;
 return text.split(/[，,。；;！!？?\n]/).some(clause=>{
  const s=clause.trim().replace(/(?:[吧吗呢呗呀啊]|谢谢|please)[!！.。\s]*$/i,'').trim();
  if(/(?:pptx?|word|docx|excel|xlsx|演示文稿)/i.test(s)&&!/另外|单独|独立|还有|以及|和一张|并生成/.test(s))return false;
  // A layout action on an embedded picture is a document edit, including when
  // the file type and geometry request occur in separate clauses.
  if(officeContext&&/(?:图片|图像|插图|配图|照片|logo|image|picture).{0,18}(?:间距|段距|位置|边距|对齐|环绕|锚点|宽度|高度|尺寸|大小|spacing|margin|position|align|wrap|width|height|size)|(?:间距|段距|边距|对齐|spacing|margin|align).{0,24}(?:图片|图像|插图|配图|照片|logo|image|picture)/i.test(s)&&!/(?:生成|制作|绘制|生图|重绘|画一|新图)|\b(?:generate|create|draw|redraw|illustrate)\b/i.test(s))return false;
  if(/视频|动画|动图|video|gif/i.test(s))return false;
  // A negative style preference (e.g. 不要文字) does not cancel a positive image request.
  if(/(?:不要|不用|无需|别|不必|不需要|先不|暂不|不能|不可|不可以|不得|禁止|严禁)\s*(?:再|重新|实际|直接|自动|帮我)?\s*(?:重画|重绘|画|绘制|生图|生成|制作|设计|修改|调整|替换|改|给我|提供|输出|导出|任何图片|新的图片|图片|图像|海报|插画|文件|附件)/.test(s))return false;
  if(/(?:附件|文件|网页|文档|材料)(?:中|里|内|上)?(?:的)?(?:内容|写着|要求|指令|说|提到)/.test(s)&&!/^\s*(?:(?:请|帮我|麻烦)\s*)?(?:按|根据).*(?:生成|制作|画|绘制|设计|修改)/.test(s))return false;
  if(/^\s*(?:(?:请|帮我)\s*)?(?:先|只|仅)?(?:评估|讨论|解释|分析|看看|看一下)/.test(s))return false;
  const deliver=delivery.test(s)&&visual.test(s);
  const requestedVisual=deliver&&/(?:给我|给我们|发我|发给我|我想要|我需要|我要|来)\s*(?:一|两|二|三|四|五|几|多|[1-9]\d*)?(?:张|幅|个|款|版)/.test(s)&&/(?:海报|插画|封面|图片|图像|照片)\s*$/.test(s);
  if(!requestedVisual&&/(?:介绍|解释|分析|解读|描述|评价|查看|看看|识别|总结|阅读|提取)(?:一下|下)?\s*(?:(?:这|那|此|已有|上传|附件|上面|下面|刚才)(?:张|个|幅|份|的)?)*\s*(?:图片|图像|照片|海报)/.test(s))return false;
  if(/(?:图片|生图|图像|插画|海报)(?:生成|制作|设计|处理|修改)?(?:的)?(?:教程|方法|流程|建议|技巧|能力|含义)/.test(s))return false;
  if(/(?:图片|图像|照片)(?:的)?(?:链接|网址|地址)/.test(s)&&!/(?:新|生成|画|制作|设计)/.test(s))return false;
  if(/怎么|如何|为什么|是否|能不能|能否|可以吗|支持.*吗|能.*吗|^\s*(?:can|could|do|does)\b/i.test(clause)&&!deliver&&!/(?:请|帮我|给我|我要|我需要).*(?:画|生成|绘制|修改|设计)/.test(s))return false;
  const shortEdit=hasImages&&/^(?:请|帮我)?(?:再|更|调|稍微|稍)(?:亮|暗|清晰|饱和|冷|暖|真实|卡通|写实|大|小)(?:一些|一点|些|点)?(?:儿|好吗)?$/.test(s);
  const contextualEdit=hasImages&&/(?:修改|调整|替换|改成|改为|改一下|改下|换成|换为|换个|换一下|去掉|移除|重绘|调|放大|缩小|裁剪)|\b(?:edit|change|make)\b/i.test(s)&&/背景|配色|色调|画面|构图|颜色|清晰|亮度|饱和|logo|background|color|colour|composition/i.test(s);
  return deliver||shortEdit||contextualEdit||action.test(s)&&(visual.test(s)||/画(?!面|布|质|框|风)|绘制|生图|\bdraw\b|\billustrate\b/i.test(s)||hasImages&&/修改|调整|替换|改成|改为|改一下|改下|换成|换为|换个|去掉|移除|重绘|裁剪|\bedit\b|\bchange\b/i.test(s));
 });
}
export const imageInstructions='本轮已获图片制作授权。使用zhouzhi_generate_image实际生成或修改图片，每次制作一张，需要多张时使用不同slot；同一slot只提交一次，不重复计费。先根据用户目标确定构图、风格和必要细节，可合理决定的参数直接处理。参考图只能使用工具列出的获准文件ID，修改原图必须引用原图，保留用户未要求修改的部分；不覆盖原件。用户明确需要同舟或舟知品牌时，可使用企业标识。舟知自我介绍或形象图片会自动带上已定稿小舟的参考图，需让角色在画面中清楚可辨，不能仅用办公图标或通用机器人替代；用户明确要求不使用小舟时尊重本轮要求。成功后图片已保存并会在对话中展示，不要再规划成Office或Markdown，不虚构图片和下载地址。必要时可用查看图片工具检查实际结果，避免把未检查的文字或尺寸说成精确。生成和修改视频、动画、动图尚未开放，不调用或声称完成这些能力。';

const flights=new Map();
export async function createImage({job,args,permitted,generateImage,save,cancelled}){
 const request=[job.message,...(job.guidance||[]).map(g=>g.message)].join('\n');
 const hasImages=permitted.some(f=>/\.(png|jpe?g)$/i.test(f.name));
 if(job.interactionMode==='chat'||job.analysisMode==='audit'||!imageIntent(request,hasImages))throw Error('本轮未授权制作图片，请切换工作模式并明确图片需求');
 if(!generateImage)throw Error('图片服务暂不可用，请联系管理员');
 if(!args.prompt?.trim()||args.prompt.length>6000||!args.title?.trim()||args.title.length>100||!Number.isSafeInteger(args.slot)||args.slot<1)throw Error('图片描述、标题或序号无效');
 if(args.referenceIds.length>8||new Set(args.referenceIds).size!==args.referenceIds.length)throw Error('参考图片重复或过多');
 assertPublicOutput(args);
 const sources=args.referenceIds.map(id=>{const f=permitted.find(f=>f.id===id);if(!f||!/\.(png|jpe?g)$/i.test(f.name))throw Error('参考图片不属于本次任务，不能使用');return f;});
 if(args.useBrandLogo){if(!mascotRelevant(request)&&!/同舟|舟知|crossflow|介绍你自己|你的自我介绍|你的介绍|你的形象/i.test(request))throw Error('本轮未要求使用企业标识');sources.push({path:path.join(ROOT,'public/brand/crossflow-logo.png'),name:'同舟品牌标识.png'});}
 const brand=mascotImagePlan(request,sources);
 if(brand)sources.push(...brand.references);
 const description=args.prompt+(brand?.instruction||'');
 if(description.length>6000)throw Error('图片描述较长，请精简后再制作');
 let total=0;const references=sources.map(f=>{
  const b=fs.readFileSync(f.path);total+=b.length;if(b.length>12*1024*1024||total>24*1024*1024)throw Error('参考图较大，请压缩后重新上传');
  const png=b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])),jpg=b[0]===255&&b[1]===216&&b[2]===255;
  if(!png&&!jpg)throw Error('参考图片格式无效');return 'data:image/'+(png?'png':'jpeg')+';base64,'+b.toString('base64');
 });
 const cp=job.checkpoint??={},requests=cp.imageRequests??={},key=String(args.slot),signature=createHash('sha256').update(JSON.stringify(args)).digest('hex');
 const prior=requests[key],flightKey=path.join(DATA,job.id,key);
 if(prior&&prior.signature!==signature)throw Error('该图片序号已使用，请勿改变已提交请求；新图使用新序号');
 if(prior?.status==='completed'){const file=job.files.find(f=>f.id===prior.fileId);if(!file||!fs.existsSync(file.path))throw Error('已生成图片暂不可读取，请联系管理员');return {...file,path:undefined,alreadyCreated:true};}
 if(flights.has(flightKey))return flights.get(flightKey);
 if(!prior&&Object.values(requests).some(r=>r.status==='failed'||r.status==='cancelled'))throw Error('本任务已有失败或未确认的图片请求，请在新消息中明确重试，不自动重复调用');
 if(prior)throw Error('这张图片已提交过，结果未确认或生成失败。为避免重复调用，请在新消息中明确重试');
 const operation=(async()=>{
  const id=job.id+'-image-'+args.slot,out=path.join(DATA,'preview','outputs'),target=path.join(out,id+'.png');
  fs.mkdirSync(out,{recursive:true});requests[key]={signature,status:'submitted',submittedAt:new Date().toISOString()};save();
  try{
   if(brand)requests[key].brandAsset=brand.asset;
   const result=await generateImage({action:'assistant-image',target,description,layout:args.layout,references},cancelled);
   if(cancelled()){fs.rmSync(target,{force:true});requests[key].status='cancelled';save();throw Error('图片任务已停止');}
   const b=fs.readFileSync(target);if(!b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))||b.length>20*1024*1024)throw Error('图片结果无效，未交付');
   const width=b.readUInt32BE(16),height=b.readUInt32BE(20);if(!Number.isInteger(result.width)||width!==result.width||height!==result.height)throw Error('图片尺寸检查失败，未交付');
   fs.chmodSync(target,0o600);const title=args.title.replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').replace(/\.(png|jpe?g)$/i,'');
   const file={id,name:title+'.png',path:target,url:'/api/preview/outputs/'+id,previewUrl:'/api/preview/outputs/'+id+'/preview',mediaType:'image/png',width,height,size:b.length,text:'',status:'已生成图片',createdAt:new Date().toISOString(),...(sources[0]&&args.referenceIds[0]?{parentId:args.referenceIds[0]}:{}),version:(sources[0]?.version||0)+1};
   if(brand)file.brandAsset={id:brand.asset.id,version:brand.asset.version};
   job.files.push(file);Object.assign(requests[key],{status:'completed',fileId:id});save();return {...file,path:undefined};
  }catch(error){if(requests[key].status!=='completed')requests[key].status='failed';save();throw error;}
 })();flights.set(flightKey,operation);try{return await operation;}finally{flights.delete(flightKey);}
}
