import {instructionText} from './assistant-task-contract.mjs';
// Exact user page selectors only. This supplies a narrow layout requirement,
// never image access, an asset selection, or an exemption from rendering.
export function imageOnlyPages(message){
 const counts={一:1,二:2,两:2,三:3,四:4,五:5,六:6,七:7,八:8,九:9,十:10},pages=[];
 for(const clause of instructionText(message).split(/[，,。；;！!？?\n]/)){
  const m=/^\s*(?:请|其中)?第([1-9]\d?|[一二两三四五六七八九十])页(?:只|仅)(?:放|展示|保留|呈现|使用|包含)[^。；\n]{0,45}(?:原始图片|原图|图片)\s*$/.exec(clause.trim());if(!m)continue;
  const page=counts[m[1]]||Number(m[1]);if(page>=1&&page<=30&&!pages.includes(page))pages.push(page);
 }
 return pages;
}
export function validImageOnlyPage(plan,slide,page,{imageOnlyPages=[],sourceImageIds=[]}={}){
 if(!imageOnlyPages.includes(page)||slide.elements?.length!==1)return false;
 const image=slide.elements[0],asset=(plan.assets||[]).find(a=>a.id===image.assetId);
 return image.kind==='image'&&image.layer==='content'&&image.fit==='contain'&&image.width>=640&&image.height>=300&&asset?.kind==='uploaded'&&sourceImageIds.includes(asset.fileId);
}
