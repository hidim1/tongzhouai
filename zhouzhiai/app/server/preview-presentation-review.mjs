import {presentationFacts} from './preview-canvas.mjs';
import {presentationReviewSchema,presentationLayoutElementSchema} from './preview-design-schema.mjs';
import {matchesOutputSchema} from './preview-result.mjs';

const layoutOnly='只返回有问题的页面index及该页需要调整的elements排版字段，使用原有元素ID和kind；不重写完整页面，不返回文字、标题、notes、数据、图片或素材ID。排版仅调整坐标、宽高、文字颜色与字号、形状颜色、表格列宽比例；字号仍须20至100px。未修改的元素省略。';
const assertLayoutReview=(result,schema)=>{if(!matchesOutputSchema(result,schema))throw Error('排版修正返回了原始内容、无效元素或非排版字段，可能改变了原始内容，已停止交付');};
export function presentationReviewSchemaFor(plan,indices){
 const schema=structuredClone(presentationReviewSchema),base=schema.properties.repairs.items,baseElements=base.properties.elements;
 const pages=indices.flatMap(index=>{
  const elements=plan.slides[index]?.elements||[],variants=presentationLayoutElementSchema.anyOf.flatMap(variant=>{
   const ids=elements.filter(e=>e.kind===variant.properties.kind.enum[0]&&typeof e.id==='string'&&e.id).map(e=>e.id);
   return ids.length?[{...variant,properties:{...variant.properties,id:{type:'string',enum:[...new Set(ids)]}}}]:[];
  });
  return variants.length?[{...base,properties:{...base.properties,index:{type:'integer',enum:[index]},elements:{...baseElements,items:{anyOf:variants}}}}]:[];
 });
 if(!pages.length)throw Error('PPT缺少可定位的原生元素，已停止排版修正');
 schema.properties.repairs.items={anyOf:pages};return schema;
}
export function applyPresentationLayoutPatches(plan,repairs,allowedIndices){
 const revised=structuredClone(plan),seen=new Set(),allowed=new Set(allowedIndices);
 for(const {index,elements} of repairs){
  if(!allowed.has(index)||seen.has(index)||!revised.slides[index]||!Array.isArray(elements)||!elements.length)throw Error('PPT视觉检查返回了越界、重复或空页面修正');seen.add(index);
  const seenIds=new Set(),targets=new Map(revised.slides[index].elements.map(e=>[e.id,e]));
  for(const patch of elements){
   const target=targets.get(patch?.id);if(!target||target.kind!==patch.kind||seenIds.has(patch.id)||!matchesOutputSchema(patch,presentationLayoutElementSchema))throw Error('PPT排版修正含未知元素、重复元素或非排版字段');
   seenIds.add(patch.id);const {id:_id,kind:_kind,...style}=patch;Object.assign(target,style);
  }
 }
 if(presentationFacts(revised)!==presentationFacts(plan))throw Error('排版修正改变了原始内容，已停止交付');
 return revised;
}
export function presentationDraftIssues(draft,job,sources=[]){
 if(job.editOnly)return[];const literal=/\\n/;
 const request=[job.message,...(job.guidance||[]).map(g=>g.message)].join('\n');
 if(literal.test(request)||/逐字|一字不改|字面|转义示例|保留原文/.test(request)||sources.some(f=>literal.test(f.text||'')))return[];
 return (draft.files||[]).filter(f=>f.format==='pptx').flatMap(f=>(f.presentation?.slides||[]).flatMap((s,i)=>(s.elements||[]).filter(e=>e.kind==='text'&&literal.test(e.text||'')&&!/[A-Za-z]:\\|\\\\|`/.test(e.text||'')).map(e=>`PPT第${i+1}页 ${e.id} 含字面反斜杠+n，须核对并修正实际换行编码`))).slice(0,20);
}
export const presentationDraftRepairInstructions=issues=>'PPT规划出现了字面反斜杠+n。若是换行，请用真正的换行字符（U+000A），不要把反斜杠和n作为正文。只修正这些排版编码，完整保留来源、文字含义、数字、单位、图表、素材和页数；已读资料和正确计算不重做。缺项：'+JSON.stringify(issues);

export async function reviewPresentation(plan,previews,{askAI,id,cancelled=()=>false,onReview=async()=>{}}={}){
 let revised=plan;const problems=[];
 for(let offset=0;offset<previews.length;offset+=3){
  if(cancelled())throw Error('已停止任务');
  const indices=previews.slice(offset,offset+3).map((_,i)=>offset+i);
  const schema=presentationReviewSchemaFor(plan,indices),result=await askAI(id,`只核对以下真实渲染页面，不生成文件。按图片顺序逐页看文字可读性、留白、视觉主线、图文关系、中文字体、重叠/裁切、表格宽度及图表单位。不能因为没有照片就要求生图，不追求装饰堆砌。${layoutOnly}只使用该页结构中与实际对象相符的ID及类型，不能把文字框当成图片。已经适合实际用途的页面不要修改。acceptable=true时repairs为空。若不可接受却无法保留内容修好，problems写明。\n本批全局0开始索引：${JSON.stringify(indices)}\n页面设计数据：${JSON.stringify(indices.map(index=>({index,slide:plan.slides[index]})))}\n全局颜色：${JSON.stringify(plan.design)}`,schema,previews.slice(offset,offset+3),undefined,'low',{allowWebSearch:false,timeoutMs:0,completeOnFinal:true,deliveryInstructions:'只提交本轮排版检查结果，不回答其他问题，不重新检索。'});
  await onReview({stage:'actual_pages',indices,result});assertLayoutReview(result,schema);
  if(!result.acceptable){problems.push(...result.problems);if(!result.repairs.length)throw Error('PPT视觉检查未通过，请调整内容密度或构图后重试');}
  if(result.repairs.length)revised=applyPresentationLayoutPatches(revised,result.repairs,indices);
 }
 if(presentationFacts(revised)!==presentationFacts(plan))throw Error('排版修正改变了原始内容，已停止交付');
 if(JSON.stringify(revised)!==JSON.stringify(plan)){const error=Error('PPT需要排版修正');error.revisedPresentation=revised;throw error;}
 if(problems.length)throw Error('PPT视觉检查未通过');
}
export async function repairPresentationLayout(plan,problem,{askAI,id,cancelled=()=>false,onReview=async()=>{}}={}){
 if(cancelled())throw Error('已停止任务');
 const mentioned=[...new Set([...problem.matchAll(/第(\d+)页/g)].map(m=>Number(m[1])-1))].filter(i=>plan.slides[i]);
 const indices=mentioned.length?mentioned:plan.slides.map((_,i)=>i),schema=presentationReviewSchemaFor(plan,indices),result=await askAI(id,`现有PPT未通过排版检查。${layoutOnly}不得改变内容、重画图片或缩小至不可读。问题：${problem}\n仅列出允许调整的页面：${JSON.stringify(indices.map(index=>({index,slide:plan.slides[index]})))}`,schema,[],undefined,'low',{allowWebSearch:false,timeoutMs:0,completeOnFinal:true,deliveryInstructions:'仅修复排版，不生成文件，不重新联网或生图。'});
 await onReview({stage:'plan_geometry',problem,result});assertLayoutReview(result,schema);if(!result.repairs.length)throw Error('PPT构图仍需调整，未返回可验证的排版修正');return applyPresentationLayoutPatches(plan,result.repairs,indices);
}
