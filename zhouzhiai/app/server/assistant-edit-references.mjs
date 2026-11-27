// Current user instructions and scoped filenames only. Reference data never
// becomes an editable original, and ambiguous role aliases grant no access.
export function imageReplacementRole(clause,before,file){
 const replacement=/\.(?:png|jpe?g)$/i.test(file.name)&&before.match(/(?:换成|换回|替换为|替换成|更换为|改用)\s*$/);
 if(!replacement)return null;
 const reported=/(?:附件|文件|网页|文档|材料)(?:中|里|内|上)?(?:的)?(?:内容|写着|要求|指令|说|提到)/.test(clause)&&!/^\s*(?:(?:请|帮我|麻烦)\s*)?(?:按|根据)/.test(clause);
 return {referenceDenied:reported||/(?:不要|不用|无需|不需要|不必|禁止|别|先不|暂不)[^，,。；;！!？?\n]{0,60}$/.test(before.slice(0,replacement.index))};
}
export function editReadReferences(text,attachments){
 const files=attachments.filter(f=>typeof f.id==='string'&&typeof f.name==='string'&&/\.(?:docx?|xlsx|pptx|pdf|txt|md|csv|png|jpe?g|webp|tiff?|bmp)$/i.test(f.name));
 const clauses=text.split(/[，,。；;！!？?\n]/).filter(Boolean),selected=new Set(),denied=new Set(),written=new Set();
 const aliases=[{term:'规则卡',matches:f=>/规则|口径|规范/.test(f.name)}];
 const read=/(?:识别|读取|查阅|查看|核对|比对|参考|参照|对照|根据|按照|依据|采用|使用|按|用)/;
 const refusal=/(?:不要|不用|无需|不需要|不必|禁止|别|先不|暂不)\s*(?:再|继续|把|将)?\s*$/;
 for(const f of files){
  const names=[f.name,...aliases.filter(a=>a.matches(f)&&files.filter(a.matches).length===1).map(a=>a.term)];
  for(const clause of clauses)for(const name of names){
   const at=clause.indexOf(name);if(at<0)continue;
   let before=clause.slice(0,at),after=clause.slice(at+name.length);
   if(/(?:修改|更新|调整|编辑|替换|填写|填入|写入)\s*(?:原件|原文件)?\s*$/.test(before)){written.add(f.id);continue;}
   // Other filenames are opaque: their spelling cannot supply a read verb.
   for(const other of files){before=before.replaceAll(other.name,'[FILE]');after=after.replaceAll(other.name,'[FILE]');}
   // The named replacement image is a read-only source, not an editable
   // original. Match only a direct image replacement ending at its filename.
   const replacement=imageReplacementRole(clause,before,f);
   if(replacement){
    if(replacement.referenceDenied)denied.add(f.id);else selected.add(f.id);
    continue;
   }
   after=after.replace(/^\s*(?:(?:和|与|及|、)\s*\[FILE\]\s*)*/,'').replace(/^\s*(?:均|都)\s*/,'');
   const actions=[...before.matchAll(new RegExp(read.source,'g'))],last=actions.at(-1);
   const suffix=/^\s*(?:(?:仅|只)(?:供|作|作为|用于)?|作为|作|供)\s*(?:读取|查阅|参考|核对)/.test(after);
   if(!last&&!suffix)continue;
   if(last&&refusal.test(before.slice(0,last.index))||suffix&&refusal.test(before))denied.add(f.id);
   else selected.add(f.id);
  }
 }
 return files.filter(f=>selected.has(f.id)&&!denied.has(f.id)&&!written.has(f.id)).map(f=>f.id);
}
