// Concepts support retrieval. Only a reviewer can assert a typed engineering relationship.
import {KnowledgeStore, KNOWLEDGE_PARSER_VERSION} from './knowledge-store.mjs';
export const concepts = {
  汽蚀余量:['气蚀余量','NPSH','必需汽蚀','有效汽蚀'],清洗泵:['CIP泵','清洗供液泵'],供液系数:['平均通量','两倍点通量','输料泵流量'],
  膜壳接口:['壳体接口','透析口','膜壳端口'],位号编码:['位号规则','元件位号'],
  电渗析:['电驱动膜','膜对','整流电源'],双极膜:['双极膜堆','酸室','碱室'],
  材质:['选材','腐蚀','耐蚀','不锈钢','316L'],品牌:['工业高配','工业标准','工业经济','卫生配置'],
  连接件:['法兰','卡箍','拷贝林','拷贝琳'],离心泵:['多级泵','机封','机械密封','CDMF','南元'],
  膜面积:['有效面积','CT98A','CT98SS'],功率:['电机','变频器','装机负荷'],仪表:['温度计','流量计','位号'],
  膜元件:['膜芯','卷式膜元件','8040','4040'], 膜壳:['压力容器','装芯数'],
  纳滤:['卷式纳滤','纳滤膜'], 反渗透:['卷式反渗透','反渗透膜'],
  管道:['管路','管段','配管'], 管径:['口径','管道内径','公称直径'],
  压力等级:['耐压','承压','公称压力'], 壁厚:['管壁厚度','管厚'],
  流道:['隔网','进料通道'], 通量:['膜通量','单位膜面积产水量'],
  扬程:['泵扬程','压头','水头提升'], 压降:['水头损失','压力损失','压力降'],
  工作压力:['运行压力','工作表压','运行表压'], 量程:['测量范围','满量程','测压范围'],
  压力表:['压力计'], 压力传感器:['压力变送器','压力测点'],
  进料泵:['输料泵','供料泵'], 增压泵:['高压泵'], 循环泵:['内循环泵'],
  过滤器:['保安过滤','滤芯过滤器'], 清洗:['cip','在线清洗'], 阀门:['自动阀','手动阀','调节阀'],
};
const scan = value => {
  const text=value.toLowerCase();
  return Object.entries(concepts).filter(([name,aliases])=>[name,...aliases].some(term=>text.includes(term.toLowerCase()))).map(([name])=>name);
};
export const relations=['选型依据','影响','连接','包含','测量'];
function schema(db){
  db.exec(`CREATE TABLE IF NOT EXISTS coil_passages(
    id INTEGER PRIMARY KEY, version TEXT NOT NULL REFERENCES document_versions(id), ordinal INTEGER NOT NULL,
    start INTEGER NOT NULL, quote TEXT NOT NULL, concepts TEXT NOT NULL, UNIQUE(version,ordinal,start));
    CREATE TABLE IF NOT EXISTS coil_terms(term TEXT NOT NULL, passage INTEGER NOT NULL REFERENCES coil_passages(id), PRIMARY KEY(term,passage));
    CREATE TABLE IF NOT EXISTS coil_relations(passage INTEGER NOT NULL REFERENCES coil_passages(id), subject TEXT NOT NULL,
    predicate TEXT NOT NULL, object TEXT NOT NULL,PRIMARY KEY(passage,subject,predicate,object));`);
}
const indexed=db=>!!db.prepare("SELECT 1 FROM sqlite_master WHERE name='coil_passages'").get();
export function indexDocument(store,version){
  schema(store.db);
  const pages=store.db.prepare(`SELECT u.ordinal,CASE WHEN length(trim(u.text))>=12 OR r.text IS NULL THEN u.text ELSE r.text END text FROM document_versions v JOIN extractions e ON e.blob_sha256=v.blob_sha256 AND e.parser_version=?
    JOIN content_units u ON u.extraction_id=e.id LEFT JOIN ocr_jobs j ON j.source_unit_id=u.id AND j.engine_version='mac-text-v1' LEFT JOIN ocr_results r ON r.job_id=j.id WHERE v.id=?`).all(KNOWLEDGE_PARSER_VERSION,version);
  // Extend terms on unchanged passages without replacing IDs or losing reviewed edges.
  const insert=store.db.prepare(`INSERT INTO coil_passages(version,ordinal,start,quote,concepts) VALUES(?,?,?,?,?)
    ON CONFLICT(version,ordinal,start) DO UPDATE SET concepts=excluded.concepts
    WHERE coil_passages.quote=excluded.quote AND coil_passages.concepts<>excluded.concepts RETURNING id`);
  const term=store.db.prepare('INSERT OR IGNORE INTO coil_terms VALUES(?,?)');
  for(const page of pages){
    for(let start=0;start<page.text.length;){
      let end=Math.min(page.text.length,start+650);
      if(end<page.text.length){
        const last=Math.max(page.text.lastIndexOf('\n',end-1),page.text.lastIndexOf('。',end-1));
        if(last>start+140)end=last+1;
      }
      const quote=page.text.slice(start,end), keys=scan(quote);
      if(keys.length){
        const row=insert.get(version,page.ordinal,start,quote,JSON.stringify(keys));
        if(row)for(const key of keys)term.run(key,row.id);
      }
      start=end;
    }
  }
}
// Scope only explicitly numbered SW8040 cases. General rules and manuals remain searchable.
export function caseScope(query){
  const q=query.normalize('NFKC');
  const counts=[...new Set([...q.matchAll(/(?:V1H4\(\s*(\d{1,3})\s*\)|(?<!\d)(\d{1,3})\s*(?:支|只|根|个)?\s*膜?壳)/gi)].map(m=>Number(m[1]||m[2])).filter(n=>n>0))];
  for(const m of q.matchAll(/((?:\d{1,3}\s*[,、和及与]\s*)+\d{1,3})\s*(?:支|只|根|个)?\s*膜?壳/g)){
    for(const n of m[1].match(/\d+/g).map(Number))if(n>0&&!counts.includes(n))counts.push(n);
  }
  if(!counts.length)return {counts,filter:'',boost:'0',group:'0'};
  const title="replace(replace(replace(lower(d.title),'（','('),'）',')'),' ','')";
  const family='sw8040-8n40n1-v1h4(';
  const group='CASE '+counts.map(n=>"WHEN instr("+title+",'"+family+n+")')>0 THEN "+n).join(' ')+' ELSE 0 END';
  return {counts,group,filter:" AND (instr("+title+",'"+family+"')=0 OR ("+group+")>0)",boost:'CASE WHEN ('+group+')>0 THEN 20 ELSE 0 END'};
}

// Give each explicitly compared case one leading hit before pagination.
// Keep exact model relevance ahead of diversity and preserve the original tie order.
export function casePage(sql,scope,order){
  const page=' LIMIT ? OFFSET ?';
  // Keep one relevant row per current document ahead of repeated chunks.
  // Apply the window before LIMIT/OFFSET so subsequent pages remain stable.
  if(scope.compareSheets)return `WITH candidates AS (${sql}), ranked AS (
    SELECT *,row_number() OVER(PARTITION BY title ORDER BY topic_score DESC,${order}) AS within_document,
      ${scope.counts.length>1?`row_number() OVER(PARTITION BY case_id ORDER BY topic_score DESC,${order})`:'0'} AS case_position,
      row_number() OVER(ORDER BY ${order}) AS overall FROM candidates
  ) SELECT * FROM ranked ORDER BY CASE WHEN focus_score>0 AND overall=1 THEN 0 ELSE 1 END,
    CASE WHEN case_id>0 AND case_position=1 THEN 0 ELSE 1 END,
    CASE WHEN case_id>0 AND topic_score>0 AND within_document=1 THEN 0 ELSE 1 END,${order}`+page;
  if(scope.counts.length<2)return sql+' ORDER BY '+order+page;
  return `WITH candidates AS (${sql}), ranked AS (
    SELECT *,row_number() OVER(PARTITION BY case_id ORDER BY ${order}) AS within_case FROM candidates
  ) SELECT * FROM ranked ORDER BY focus_score DESC,
    CASE WHEN case_id>0 AND within_case=1 THEN 0 ELSE 1 END,${order}`+page;
}
// Prefer the actual model or instrument in the cited text. A model in the
// middle of a material list is more useful than a keyword in a document title.
// An explicit document name is a source constraint. A revision like V2.0
// must never select unrelated manuals just because they use that revision.
const namedTitles=['压力驱动膜装置工艺研发准则','电驱动膜装置工艺研发准则','工艺元件位号编码规则','膜预算平台资料疑问','机械密封材料标识代号','膜分离术语、系统设计的相关概念','3.实操案例'];
const normalizeTitle=s=>s.normalize('NFKC').toLowerCase().replace(/\.(?:docx?|xlsx?|pdf)(?![a-z])/g,'').replace(/\s+/g,'');
// A pasted case filename identifies the source, including either date position.
// A family code on its own still allows comparison across different documents.
const caseFile=/(?:\d{8}-)?sw8040-8n40n1-v1h4\(\s*\d{1,3}\s*\)-(?:[\u3400-\u9fff\d]+-){1,4}(?:标准装备研发需求表|(?:标准装备研发)?规模计算表|规模计算书|工艺材料清单|工艺流程图|报价书)(?:-\d{8})?/gi;
export function namedScope(db,query){
  const requests=[];
  // Keep spaces after a revision until its end has been parsed (e.g. V2.0 EPDM).
  const q=query.normalize('NFKC').toLowerCase().replace(/\.(?:docx?|xlsx?|pdf)(?![a-z])/g,'');
  const versionAt=s=>s.match(/^(?:一览表)?[\s》】」:(_-]*(?:\d{8}[-_\s])?(v\d+(?:\.\d+)*)(?![a-z\d]|\.\d)/)?.[1];
  const rest=q.replace(/《([^《》]{2,160})》/g,(whole,raw,i)=>{
    const suffix=raw.match(/[\s(_-]*(v\d+(?:\.\d+)*)\)?\s*$/);
    const title=normalizeTitle(suffix?raw.slice(0,suffix.index):raw);
    if(title)requests.push({title,version:suffix?.[1]||versionAt(q.slice(i+whole.length))});
    return ' ';
  });
  for(const m of rest.matchAll(caseFile))requests.push({title:normalizeTitle(m[0]),version:versionAt(rest.slice(m.index+m[0].length))});
  const compact=rest.replace(/(v\d+(?:\.\d+)*)\s+(?=[a-z\d])/g,'$1，').replace(/\s+/g,'');
  for(const title of namedTitles.map(normalizeTitle)){
    for(const tail of compact.split(title).slice(1))requests.push({title,version:versionAt(tail)});
  }
  if(!requests.length)return null;
  const docs=db.prepare('SELECT id,title FROM documents WHERE current_version_id IS NOT NULL').all();
  const missing=[],ids=new Set();
  for(const {title,version} of requests){
    const hits=docs.filter(d=>{
      const name=normalizeTitle(d.title);
      return (title==='3.实操案例'?/(?:^|[^0-9])3\.实操案例/.test(name):name.includes(title))&&(!version||[...d.title.normalize('NFKC').toLowerCase().matchAll(/v\d+(?:\.\d+)*(?![a-z\d]|\.\d)/g)].some(m=>m[0]===version));
    });
    if(!hits.length)missing.push(title+(version?.toUpperCase()||''));
    for(const hit of hits)ids.add(hit.id);
  }
  return {filter:ids.size?' AND d.id IN ('+[...ids].map(()=>'?').join(',')+')':' AND 0',params:[...ids],missing:[...new Set(missing)]};
}
// Once a file is pinned, rank its pages by the remaining question. Keep
// offsets in the original source, including whitespace introduced by OCR.
export function namedTopic(query){
  let text=query.normalize('NFKC').replace(/《[^《》]{2,160}》/g,' ');
  text=text.replace(caseFile,' ');
  for(const title of namedTitles){
    const pattern=[...title].map(c=>c.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('\\s*');
    text=text.replace(new RegExp(pattern,'gi'),' ');
  }
  return text.replace(/\bv\d+(?:\.\d+)*\b|\.(?:pdf|docx?|xlsx?)\b/gi,' ')
    .replace(/请问|根据|查找|查阅|查询|帮我|一下|什么|如何|怎么|是否|为什么|哪些|多少|关于|有关|规定|说明|文档|文件|资料|中的|里面|要求吗|的|是|吗|呢/g,' ').trim();
}
// Case questions often use different names for the same feed pump. These
// aliases only locate source rows; they never select equipment or resolve versions.
const pumpNames=/输料泵|进料泵|供料泵|增压泵|循环泵|清洗泵|补水泵/g;
const pumpName=s=>s.replace(/^(进料|供料)泵$/,'输料泵');
export function caseSheetTopic(query,scope,db){
  if(!scope.counts.length)return null;
  const q=query.normalize('NFKC');
  const pumps=[...new Set((q.match(pumpNames)||[]).map(pumpName))];
  const values=[...new Set(q.match(/\d+\.\d+/g)||[])].slice(0,8);
  if(!pumps.length&&!(values.length>=2&&/来源|差异|冲突|比较|对比|版本|扬程|功率|流量/.test(q)))return null;
  // A named case with its own pump sheets need not sort every manual in
  // the library. Keep cross-document requests and absent cases searchable.
  const focus=lookupFocus(q);
  if(db&&!focus.models.length&&!focus.materials.length&&!focus.instruments.length&&
    !/准则|手册|规范|其他|其它|跨项目|通用|标准要求|对照标准|选型|计算依据|曲线|故障|维修|安装|本项目|新项目|如何|怎么/.test(q)&&
    db.prepare("SELECT 1 FROM documents d WHERE current_version_id IS NOT NULL AND ("+scope.group+")>0 AND (title LIKE '%规模计算%' OR title LIKE '%工艺材料清单%') LIMIT 1").get())
    scope.filter=' AND ('+scope.group+')>0';
  return {pumps,values};
}
function sheetRowMatch(text,{pumps,values}){
  let score=0,offset=null;
  for(const line of text.matchAll(/^[^\n]+/gm)){
    const row=line[0],cells=row.match(/(?:^|\|\s*)[A-Z]{1,3}\d+\s/g);
    if(!cells||cells.length<2)continue;
    const labels=(row.match(pumpNames)||[]).map(pumpName);
    const matches=pumps.filter(p=>labels.includes(p)).length;
    const decimals=row.match(/\d+\.\d+/g)||[];
    const numbers=values.filter(v=>decimals.includes(v)).length;
    if(pumps.length?!matches:!numbers)continue;
    // Power sheets also have three adjacent numbers (kW, count, standby).
    // Prefer an explicit duty or a pump/model followed by Q, H and power.
    // This only ranks quotes. Values and their units still need the source header.
    const fields=row.split(/\s*\|\s*/).map(s=>s.replace(/^[A-Z]{1,3}\d+\s+/,''));
    const numeric=s=>/^\d+(?:\.\d+)?$/.test(s);
    const hydraulic=fields.some(s=>/扬程\s*[:：]?\s*\d/.test(s)&&/流量|m[³3]\/h/i.test(s))||
      fields.some((s,i)=>s.length<64&&s.match(pumpNames)&&fields[i+1]&&!numeric(fields[i+1])&&
        numeric(fields[i+2])&&numeric(fields[i+3])&&numeric(fields[i+4]));
    const strength=matches*20+numbers*8+(hydraulic?40:0)+Math.min(cells.length,12);
    if(strength>score){score=strength;offset=line.index;}
  }
  return {score,offset};
}
export function topicMatch(text,topic){
  if(!topic||!text)return {score:0,offset:null};
  if(typeof topic==='object')return sheetRowMatch(text,topic);
  const words=[...new Set(topic.match(/[\u3400-\u9fff]{2,32}/g)||[])].slice(0,16);
  let score=0,best=0,offset=null;
  for(const word of words){
    const parts=new Set([word]);
    for(let i=0;i+1<word.length;i++)parts.add(word.slice(i,i+2));
    for(const part of parts){
      const hit=text.search(new RegExp([...part].join('\\s*')));
      if(hit<0)continue;
      const weight=part===word?4+word.length:1;
      score+=weight;
      if(weight>best){best=weight;offset=hit;}
    }
  }
  // A historical summary can mention the same pump. Prefer its actual worksheet
  // row, keeping offsets in the original text for both the excerpt and citation.
  const pumps=topic.match(/输料泵|进料泵|增压泵|循环泵|清洗泵|补水泵/g);
  if(pumps){
    let strongest=0;
    for(const line of text.matchAll(/^[^\n]+/gm)){
      const cells=line[0].match(/(?:^|\|\s*)[A-Z]{1,3}\d+\s/g);
      if(!cells||cells.length<3)continue;
      const matches=pumps.filter(p=>line[0].includes(p));
      if(!matches.length)continue;
      const strength=matches.length*20+Math.min(cells.length,12);
      if(strength>strongest){strongest=strength;offset=line.index;}
    }
    score+=strongest;
  }
  if(/目\s*录/.test(text.slice(0,120))||/(?:[.·…]{3,}\s*\d+\s*){2}/.test(text))score*=0.25;
  return {score,offset};
}
const topicRegistered=new WeakSet(),sheetRegistered=new WeakSet();
export function topicRank(db,topic,columns,scope=null){
  if(scope?.compareSheets){
    const params=[],scores=columns.map(col=>{
      params.push(JSON.stringify(topic));
      return 'zz_sheet_row('+col+',?)';
    });
    if(!sheetRegistered.has(db)){
      db.function('zz_sheet_row',{deterministic:true},(text,q)=>topicMatch(text,JSON.parse(q)).score);
      sheetRegistered.add(db);
    }
    const sql=scores.length===1?scores[0]:'max('+scores.join(',')+')';
    return {sql:'CASE WHEN ('+scope.group+')>0 THEN '+sql+' ELSE 0 END',params};
  }
  if(!/[\u3400-\u9fff]{2}/.test(topic))return {sql:'0',params:[]};
  if(!topicRegistered.has(db)){
    db.function('zz_topic_score',{deterministic:true},(text,q)=>topicMatch(text,q).score);
    topicRegistered.add(db);
  }
  const scores=columns.map(column=>'zz_topic_score('+column+',?)');
  return {sql:scores.length===1?scores[0]:'max('+scores.join(',')+')',params:columns.map(()=>topic)};
}
export function lookupFocus(query){
  const tokens=query.normalize('NFKC').replace(caseFile,' ').toLowerCase().replace(/\.(?:pdf|docx?|xlsx?)\b/g,'').match(/[a-z][a-z0-9]*(?:[./_-][a-z0-9]+)*/g)||[];
  const models=[...new Set(tokens.filter(t=>t.length>=4&&/\d/.test(t)&&!/^(?:pn|dn)\d+$/.test(t)&&!/^v\d+(?:\.\d+)+$/.test(t)))].slice(0,6);
  const instruments=['温度传感器','温度变送器','温度计','压力传感器','压力变送器','压力表','流量传感器','流量计'].filter(t=>query.includes(t));
  const materials=[...new Set(tokens.flatMap(t=>t.split('/')).filter(t=>['epdm','nbr','hnbr','viton','fkm','ffkm','ptfe'].includes(t)))];
  if(query.includes('辅助密封圈'))materials.push('辅助密封圈');
  return {models,instruments,materials};
}

export function focusPosition(text,term){
  if(!text||!term)return -1;
  // Match GDM2 as a family in GDM2/231.8.50, but never YTHN-63 in YTHN-630.
  // RegExp indices address the original string so citation offsets stay exact.
  if(!/[a-z]/i.test(term))return text.indexOf(term);
  const escaped=term.replace(/[.*+?^${}()[\]\\]/g,'\\$&');
  const hit=new RegExp('(?<![a-z0-9])'+escaped+'(?![a-z0-9]|\\.\\d)','i').exec(text);
  return hit?.index??-1;
}
const registered=new WeakSet();
export function focusRank(db,focus,columns){
  if(!registered.has(db)){
    db.function('zz_focus_hit',{deterministic:true},(text,term)=>Number(focusPosition(text,term)>=0));
    registered.add(db);
  }
  const params=[];
  const score=(terms,weight)=>terms.map(term=>{
    const tests=columns.map(column=>{
      if(!/[a-z]/.test(term)){params.push(term);return 'instr('+column+',?)>0';}
      params.push(term,term);
      return '(CASE WHEN instr(lower('+column+'),?)>0 THEN zz_focus_hit('+column+',?) ELSE 0 END)';
    });
    return '(CASE WHEN '+tests.join(' OR ')+' THEN '+weight+' ELSE 0 END)';
  });
  const sql=[...score(focus.models,64),...score(focus.materials||[],4),...score(focus.instruments,1)].join('+')||'0';
  return {sql,params};
}

// A named manual alone is not evidence for a particular seal compound.
export function materialFilter(db,named,focus,columns){
  const materials=focus.materials.filter(t=>/^[a-z]+$/.test(t));
  if(!named||!materials.length||focus.models.length||focus.instruments.length)return {sql:'',params:[]};
  const rank=focusRank(db,{models:[],materials,instruments:[]},columns);
  return {sql:' AND ('+rank.sql+')>0',params:rank.params};
}
export function graphSearch(db,query,limit=8,offset=0,requested=null){
  if(!indexed(db))return [];
  const keys=scan(query),scope=caseScope(query),named=requested??namedScope(db,query);
  const exact=(query.match(/(?:[a-z]+[-\w]*\d[-\w.]*|\d{4}[a-z\d-]*)/ig)||[]).filter(t=>!/^v\d+(?:\.\d+)+$/i.test(t));
  const focus=lookupFocus(query);
  const sheet=!named&&caseSheetTopic(query,scope,db);
  scope.compareSheets=!!sheet;
  const topic=topicRank(db,named?namedTopic(query):sheet||'',['p.quote'],scope);
  const rank=focusRank(db,focus,['p.quote']),material=materialFilter(db,named,focus,['p.quote']);
  if(!keys.length&&!exact.length&&!rank.params.length){if(!scope.filter&&!named)return [];if(scope.filter)keys.push('膜壳');}
  // Sparse concept-vector cosine ranks passages across sources even when their vocabulary differs.
  const aliases=keys.flatMap(key=>concepts[key].filter(term=>query.toLowerCase().includes(term.toLowerCase())));
  const matches=[...new Set([...exact,...aliases,...keys])].slice(0,24);
  const score=matches.map(()=>'(CASE WHEN instr(lower(d.title),lower(?))>0 THEN 4 ELSE 0 END + CASE WHEN instr(lower(p.quote),lower(?))>0 THEN 2 ELSE 0 END)').join('+');
  const keyFilter=keys.length?'term IN ('+keys.map(()=>'?').join(',')+')':'0';
  const eligible=keys.length?'hits.n IS NOT NULL':exact.map(()=> 'instr(lower(p.quote),lower(?))>0').join(' OR ')||'0';
  const rows=db.prepare(casePage(`WITH hits AS (SELECT passage,count(*) n FROM coil_terms WHERE ${keyFilter} GROUP BY passage)
    SELECT p.*,v.revision,d.title,${scope.group} AS case_id,u.label,u.kind,length(trim(u.text))<12 AS ocr,(${rank.sql}) AS focus_score,(${topic.sql}) AS topic_score,
    (${scope.boost} + coalesce(hits.n*hits.n*1.0/json_array_length(p.concepts),0) + CASE WHEN d.title LIKE '%规模计算%' OR d.title LIKE '%工艺材料清单%' THEN 0.95 ELSE 0 END ${score?'+'+score:''}) score
    FROM coil_passages p ${keys.length&&!rank.params.length&&!named&&!sheet?'JOIN':'LEFT JOIN'} hits ON hits.passage=p.id JOIN documents d ON d.current_version_id=p.version
    JOIN document_versions v ON v.id=p.version JOIN extractions e ON e.blob_sha256=v.blob_sha256 AND e.parser_version=?
    JOIN content_units u ON u.extraction_id=e.id AND u.ordinal=p.ordinal
    WHERE (${eligible} OR focus_score>0 OR ${named?1:0}${sheet?' OR topic_score>0':''})${scope.filter}${named?.filter||''}${material.sql}`,scope,`focus_score DESC,topic_score DESC,score DESC,CASE WHEN title LIKE '%核算表单%' OR title LIKE '%工艺材料清单%' OR title LIKE '%规模计算%' THEN 0 ELSE 1 END,${scope.counts.length>1||sheet?'id':'p.id'}`))
    .all(...keys,...rank.params,...topic.params,...matches.flatMap(term=>[term,term]),KNOWLEDGE_PARSER_VERSION,...(keys.length?[]:exact),...(named?.params||[]),...material.params,limit,offset);
  const edges=db.prepare('SELECT subject,predicate,object FROM coil_relations WHERE passage=?');
  return rows.map(p=>({id:p.id,title:p.title,revision:p.revision,versionId:p.version,ordinal:p.ordinal,kind:p.kind,
    location:p.label,ocr:!!p.ocr,offset:p.start,quote:p.quote,concepts:JSON.parse(p.concepts),relations:edges.all(p.id)}));
}
// Extend only the budget tool's citation, never the stored graph passage or its edges.
// Two pumps of the same type can sit on opposite sides of a passage boundary.
export function adjacentPumpRows(text,hit){
  if(!text||hit.kind!=='sheet'||hit.ocr||!hit.quote||!text.startsWith(hit.quote,hit.offset))return hit;
  const family=line=>/^(?:\s*)[A-Z]{1,3}\d+\s/.test(line)&&/\|\s*[A-Z]{1,3}\d+\s/.test(line)
    ?line.match(/输料泵|进料泵|增压泵|循环泵|清洗泵|补水泵/)?.[0]:null;
  let start=text.lastIndexOf('\n',hit.offset-1)+1,end=hit.offset+hit.quote.length;
  if(text[end-1]==='\n')end--;
  else if(end<text.length){const next=text.indexOf('\n',end);end=next<0?text.length:next;}
  const first=family(text.slice(start,end).split('\n')[0]);
  const last=family(text.slice(start,end).split('\n').at(-1));
  if((!first&&!last)||end-start>1800)return hit;
  while(first&&start>0){
    const prev=start>1?text.lastIndexOf('\n',start-2)+1:0;
    if(end-prev>1800||family(text.slice(prev,start-1))!==first)break;
    start=prev;
  }
  while(last&&end<text.length){
    const next=text.indexOf('\n',end+1),stop=next<0?text.length:next;
    if(stop-start>1800||family(text.slice(end+1,stop))!==last)break;
    end=stop;
  }
  if(start===hit.offset&&end<=hit.offset+hit.quote.length)return hit;
  return {...hit,offset:start,quote:text.slice(start,Math.max(end,hit.offset+hit.quote.length))};
}
export function graphEvidence(dataDir,query,limit,offset,question='',includePumpRows=false){
  const store=new KnowledgeStore({dataDir,readOnly:true});
  try{
    const named=namedScope(store.db,question)||namedScope(store.db,query);
    const hits=graphSearch(store.db,query,limit,offset,named);
    if(includePumpRows&&hits.some(x=>x.kind==='sheet')){
      const page=store.db.prepare(`SELECT u.text FROM document_versions v
        JOIN extractions e ON e.blob_sha256=v.blob_sha256 AND e.parser_version=?
        JOIN content_units u ON u.extraction_id=e.id AND u.ordinal=? WHERE v.id=?`);
      const pages=new Map();
      for(let i=0;i<hits.length;i++){
        const h=hits[i];if(h.kind!=='sheet'||h.ocr)continue;
        const key=h.versionId+':'+h.ordinal;
        if(!pages.has(key))pages.set(key,page.get(KNOWLEDGE_PARSER_VERSION,h.ordinal,h.versionId)?.text);
        hits[i]=adjacentPumpRows(pages.get(key),h);
      }
    }
    return {hits,missingDocuments:named?.missing||[]};
  }finally{store.close();}
}
export function lookupGraph(dataDir,query,limit,offset){
  return graphEvidence(dataDir,query,limit,offset,'',true).hits;
}
export function reviewEdge(store,{id,subject,predicate,object,remove}){
  if(!indexed(store.db))throw Error('请先建立资料索引');
  const row=store.db.prepare('SELECT p.concepts FROM coil_passages p JOIN documents d ON d.current_version_id=p.version WHERE p.id=?').get(id);
  const nodes=JSON.parse(row?.concepts||'[]');
  if(!nodes.includes(subject)||!nodes.includes(object)||subject===object||!relations.includes(predicate))throw Error('请选择同一原文中的两个概念及关系');
  store.db.prepare(remove?'DELETE FROM coil_relations WHERE passage=? AND subject=? AND predicate=? AND object=?':'INSERT OR IGNORE INTO coil_relations VALUES(?,?,?,?)').run(id,subject,predicate,object);
}
