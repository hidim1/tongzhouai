// Explicit-key comparison over complete parsed sheets; no implicit first-match joins.
import {Decimal} from './assistant-decimal.mjs';
const numeric=value=>value!==null&&value!==undefined&&value!==''&&typeof value!=='boolean'&&/^[-+]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(String(value).trim())&&Number.isFinite(Number(value));
function index(sheet,keyColumn,valueColumn,startRow,endRow,keyOnly=false){
 if(!/^[A-Z]{1,3}$/.test(keyColumn)||!keyOnly&&!/^[A-Z]{1,3}$/.test(valueColumn)||!Number.isSafeInteger(startRow)||startRow<1||!Number.isSafeInteger(endRow)||endRow!==0&&endRow<startRow)throw Error('对比列或数据行范围无效');const groups=new Map();let missingKeys=0,records=0;
 for(const row of sheet.rows){const entries=Object.entries(row),rowNumber=Number(entries[0]?.[0].match(/\d+$/)?.[0]);if(!rowNumber||rowNumber<startRow||endRow&&rowNumber>endRow)continue;records++;const get=col=>entries.find(([a])=>a.replace(/\d+$/,'')===col)?.[1],raw=get(keyColumn);
  if(raw===null||raw===undefined||String(raw).trim()===''){missingKeys++;continue;}const key=String(raw).trim(),items=groups.get(key)||[];items.push(keyOnly?{row:rowNumber}:{row:rowNumber,value:get(valueColumn)??null});groups.set(key,items);
 }return {groups,missingKeys,records};
}
export function compareTableKeys(left,right,{leftKeyColumn,rightKeyColumn,leftStartRow=2,rightStartRow=2,leftEndRow=0,rightEndRow=0,offset=0,limit=100}={}){
 if(left.requiresConfirmation||right.requiresConfirmation)throw Error('识别表格存在疑点，请先人工核对数据，不自动按未确认编号对比');
 if(!Number.isSafeInteger(offset)||offset<0||!Number.isSafeInteger(limit)||limit<1||limit>200)throw Error('对比分页无效');
 const a=index(left,leftKeyColumn,null,leftStartRow,leftEndRow,true),b=index(right,rightKeyColumn,null,rightStartRow,rightEndRow,true),items=[],counts={matched:0,leftOnly:0,rightOnly:0,duplicate:0};
 for(const key of new Set([...a.groups.keys(),...b.groups.keys()])){
  const l=a.groups.get(key)||[],r=b.groups.get(key)||[],presence=!l.length?'rightOnly':!r.length?'leftOnly':'both',duplicate=l.length>1||r.length>1,status=duplicate?'duplicate':presence==='both'?'matched':presence;
  if(duplicate)counts.duplicate++;if(presence==='leftOnly')counts.leftOnly++;if(presence==='rightOnly')counts.rightOnly++;if(status==='matched')counts.matched++;
  items.push({key,status,presence,duplicate,leftOccurrences:l.length,rightOccurrences:r.length,leftRows:l.slice(0,40).map(x=>x.row),rightRows:r.slice(0,40).map(x=>x.row),rowReferencesComplete:l.length<=40&&r.length<=40});
 }
 return {mode:'keys_only',leftSheet:left.name,rightSheet:right.name,leftStartRow,rightStartRow,leftEndRow,rightEndRow,leftRecords:a.records,rightRecords:b.records,leftMissingKeys:a.missingKeys,rightMissingKeys:b.missingKeys,totalKeys:items.length,exceptionKeys:items.filter(x=>x.status!=='matched').length,counts,oneToOne:items.length>0&&!a.missingKeys&&!b.missingKeys&&!counts.leftOnly&&!counts.rightOnly&&!counts.duplicate,items:items.slice(offset,offset+limit),nextOffset:offset+limit<items.length?offset+limit:null,note:'仅按去掉首尾空格后的文本键核对对应，保留前导零；不计算或比较数量、单价与金额。重复键不取第一条，不当作一对一；空键单独计数，空表不能据此确认对应。单侧与重复计数可重叠，同一编号在单侧出现多次时两项都报告。exceptionKeys是非一一对应的唯一键数，不能把重叠分类直接相加，空键另计。汇总覆盖指定行范围全量，须排除小计合计行；重复项每侧最多展示40个行号，rowReferencesComplete=false表示行号样本未完整展示。一对一不证明名称、型号、单位等其他字段一致，须按需求另读原列核对。'};
}
export function compareTables(left,right,{leftKeyColumn,rightKeyColumn,leftValueColumn,rightValueColumn,leftStartRow=2,rightStartRow=2,leftEndRow=0,rightEndRow=0,offset=0,limit=100}={}){
 if(left.requiresConfirmation||right.requiresConfirmation)throw Error('识别表格存在疑点，请先人工核对数据，不自动按未确认数字对比');
 if(!Number.isSafeInteger(offset)||offset<0||!Number.isSafeInteger(limit)||limit<1||limit>200)throw Error('对比分页无效');const a=index(left,leftKeyColumn,leftValueColumn,leftStartRow,leftEndRow),b=index(right,rightKeyColumn,rightValueColumn,rightStartRow,rightEndRow),results=[],counts={matched:0,leftOnly:0,rightOnly:0,duplicate:0,nonNumeric:0};let leftTotal=Decimal.from(0),rightTotal=Decimal.from(0);
 for(const key of new Set([...a.groups.keys(),...b.groups.keys()])){
  const l=a.groups.get(key)||[],r=b.groups.get(key)||[];let status,difference=null,differenceDecimal=null;
  if(l.length>1||r.length>1){status='duplicate';counts.duplicate++;}
  else if(!l.length){status='rightOnly';counts.rightOnly++;}
  else if(!r.length){status='leftOnly';counts.leftOnly++;}
  else if(!numeric(l[0].value)||!numeric(r[0].value)){status='nonNumeric';counts.nonNumeric++;}
  else{status='matched';counts.matched++;const lv=Decimal.from(l[0].value),rv=Decimal.from(r[0].value);leftTotal=leftTotal.add(lv);rightTotal=rightTotal.add(rv);const diff=rv.sub(lv).result();difference=diff.value;differenceDecimal=diff.decimal;}
  results.push({key,status,left:l,right:r,difference,differenceDecimal});
 }
 return {leftSheet:left.name,rightSheet:right.name,leftStartRow,rightStartRow,leftEndRow,rightEndRow,leftRecords:a.records,rightRecords:b.records,leftMissingKeys:a.missingKeys,rightMissingKeys:b.missingKeys,totalKeys:results.length,counts,comparableTotals:{left:leftTotal.result().value,right:rightTotal.result().value,difference:rightTotal.sub(leftTotal).result().value},comparableDecimals:{left:leftTotal.result().decimal,right:rightTotal.result().decimal,difference:rightTotal.sub(leftTotal).result().decimal},items:results.slice(offset,offset+limit),nextOffset:offset+limit<results.length?offset+limit:null,note:'按去掉首尾空格后的文本键精确匹配，前导零保留。重复键不自动取第一条或相加；缺失、非数值与真实零不同。合计只涵盖指定行范围内两侧唯一匹配且均为数值的记录，不能当作整张表总额；需明确排除小计与合计行，不能双重计数。数值按十进制精确计算，长数字以decimal字段为准。'};
}
