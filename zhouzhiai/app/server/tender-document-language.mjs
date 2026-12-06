// Only project generated prose into the Word document. Keep the stored review,
// source quotations, filenames, engineering references and approval state intact.
const flags={
 engineeringApproved:['工程已审批','工程尚未审批'],reviewed:['已核对','尚未核对'],
 confirmed:['已确认','尚未确认'],complete:['预算完整','预算尚不完整'],
 purchaseApproved:['采购已审批','采购尚未审批'],actualInstallationConfirmed:['实装已确认','实装尚未确认']
};
const labels={
 sourceRevision:'来源版本',revision:'版本',auditId:'核对记录编号',clauseId:'条款编号',fileIds:'附件编号',
 sourceIds:'依据编号',rowId:'清单行号',designCapacity:'设计处理量',unitPrice:'单价',amount:'金额',
 confirmedSubtotal:'已确认小计',pendingLines:'待核清单项数',pendingExtras:'待核附加费用项数',
 identified:'可核项数',difference:'差异项数',pending:'待核项数',total:'总额',target:'目标成本',delta:'差额'
};
const flagPattern=new RegExp('\\b('+Object.keys(flags).join('|')+')\\s*[=：:]\\s*(true|false)\\b','g');
const fieldPattern=new RegExp('\\b('+Object.keys(labels).join('|')+')\\b(?=\\s*(?:[=：:、，及和]|均为空|为空|未填写|\\d))','g');
function prose(text){
 return text
  .replace(/(?:工程)?\bcheck\s*(?:及|和|与|、)\s*check\.refs\b/g,'工程核对结果及依据')
  .replace(/(?:工程)?\bcheck\.refs\b\s*(?:为空|缺失|=\s*\[\])/g,'尚缺直接工程依据')
  .replace(/(?:工程)?\bcheck\.refs\b/g,'工程核对依据')
  .replace(/工程check\b/g,'工程核对结果')
  .replace(/核验check\b/g,'核验结果')
  .replace(/(给定|所附|上述|该|逐条|按|依据)check\b/g,'$1核对结果')
  .replace(/\bcheck\.status\b/g,'工程核对结论')
  .replace(/\bCIPFILTER\b/g,'清洗过滤器选型')
  .replace(flagPattern,(_,key,value)=>flags[key][value==='true'?0:1])
  .replace(/\b(sourceRevision|revision|auditId|designCapacity|pendingLines|pendingExtras|identified|difference|pending)\s*=\s*/g,(_,key)=>labels[key]+' ')
  .replace(fieldPattern,(_,key)=>labels[key])
  .replace(/尚缺直接工程依据，尚无直接证明/g,'尚无直接证明')
  .replace(/核验工程核对结果/g,'工程核对结果');
}

export function tenderDocumentText(technical,files=[]){
 if(!technical)return technical;
 const literals=new Set();
 for(const raw of [...files.map(f=>f.name),...(technical.tenderClauses||[]).flatMap(c=>[c.quote,c.sourceLabel,c.fileName,...(c.check?.refs||[])])]){
  if(typeof raw!=='string'||!raw.trim())continue;
  literals.add(raw);
  literals.add(raw.replace(/\s+/g,' ').replaceAll('\\','\\\\').replaceAll('|','\\|'));
 }
 // Match literal strings, including the escaped Markdown form of a tender quotation.
 const list=[...literals].sort((a,b)=>b.length-a.length);
 const format=text=>{
  if(typeof text!=='string')return text;
  let pos=0,out='';
  while(pos<text.length){
   let next=text.length,literal='';
   for(const s of list){
    const i=text.indexOf(s,pos);
    if(i>=0&&i<next){next=i;literal=s;if(i===pos)break}
   }
   out+=prose(text.slice(pos,next))+literal;pos=next+literal.length;
  }
  return out;
 };
 return {...technical,summary:format(technical.summary),
  sections:(technical.sections||[]).map(s=>({...s,title:format(s.title),body:format(s.body)})),
  issues:(technical.issues||[]).map(format)};
}
