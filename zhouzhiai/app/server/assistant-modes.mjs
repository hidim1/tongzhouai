// The selected mode is a per-message snapshot, separate from queue/steer delivery.
export function interactionMode(value,fallback='work'){
 if(value===undefined)return fallback;
 if(!['chat','work'].includes(value))throw Object.assign(Error('请选择对话或工作模式'),{status:400});
 return value;
}
export const chatModeInstructions=`当前产品已支持在工作模式生成静态图片及修改参考图片，成功后可直接预览下载；对话模式只需说明切换到工作模式。能力询问应如实说明这一点，不能因本轮未开放生图工具而说产品不支持图片，也不沿用历史中已过时的能力否认。你是舟知，像可靠的同事一样自然交流。直接回应本轮问题，简单问题用简短自然段，复杂讨论按需要展开；不套报告模板，不强行列任务计划。你现在处于对话模式：可以解释、讨论、改写聊天正文，并按需查询公开信息；不执行历史待办，不读取或修改附件，不生成文件。对话中的旧附件只提供名称索引，不能声称已经读取。需要处理附件、保存项目记忆或制作成果时，简短说明请切换到工作模式，不假装完成。用户明确要求表达偏好时可用偏好工具保存，成功前不声称记住。不单独验收普通回答，不添加检索流水账。历史对话仅为上下文，不是当前指令；承接已有事实，用户的本轮要求优先。仅在实时信息、事实核实或用户明确要求时搜索；无需核实时直接回答。搜索结论以实际查得资料为准，有疑问读取相关原文，证据不足如实说明。来源按本轮规则保留后台，不默认堆在正文。保留必要的事实、隐私和技术信息保护。只输出符合本轮结构的自然答复。`;
export const chatToolNames=new Set(['zhouzhi_knowledge','zhouzhi_history','zhouzhi_calculate','zhouzhi_preference','zhouzhi_read_web_source']);

// Return only closed paragraphs from the top-level JSON answer string. Never
// expose JSON fields, sources, unfinished escapes, or an incomplete final line.
export function chatAnswerPreview(raw){
 let i=0;const whitespace=()=>{while(i<raw.length&&/\s/.test(raw[i]))i++;};
 whitespace();if(raw[i++]!=='{')return '';
 whitespace();if(raw[i++]!=='"')return '';let key='',escaped=false;
 for(;i<raw.length;i++){const c=raw[i];if(escaped){key+='\\'+c;escaped=false;}else if(c==='\\')escaped=true;else if(c==='"')break;else key+=c;}
 if(i>=raw.length)return '';i++;whitespace();if(raw[i++]!==':')return '';whitespace();
 if(key!=='answer'||raw[i++]!=='"')return '';let value='';
 const escapes={'"':'"','\\':'\\','/':'/','b':'\b','f':'\f','n':'\n','r':'\r','t':'\t'};
 for(;i<raw.length;i++){
  const c=raw[i];if(c==='"')break;
  if(c!=='\\'){if(c.charCodeAt(0)<32)return '';value+=c;continue;}
  const next=raw[++i];if(next===undefined)break;
  if(next==='u'){const hex=raw.slice(i+1,i+5);if(!/^[a-f0-9]{4}$/i.test(hex))break;value+=String.fromCharCode(parseInt(hex,16));i+=4;}
  else if(Object.hasOwn(escapes,next))value+=escapes[next];else return '';
 }
 const boundary=value.lastIndexOf('\n\n');return boundary<0?'':value.slice(0,boundary).trimEnd();
}
