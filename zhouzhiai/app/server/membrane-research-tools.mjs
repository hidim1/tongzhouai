import fs from 'node:fs';
import path from 'node:path';
import {knowledgeAvailable,knowledgeLookup} from './knowledge-reference.mjs';
import {lookupGraph,caseScope} from './knowledge-graph.mjs';
import {pumpCandidates} from './membrane-pump-evidence.mjs';
import {loopAllowance} from '../shared/membrane-standard-design.mjs';
import {createReferenceBasis} from './membrane-reference-basis.mjs';

const text={type:'string'};
const positive={type:'number',exclusiveMinimum:0};
const pumpPoint={flow:positive,head:positive,pressure:{type:'number',minimum:0},connection:text};
const count={type:'integer',minimum:0};
const object=properties=>({type:'object',properties,required:Object.keys(properties),additionalProperties:false});

export function outerPipeBudget(rates,metres,fittings) {
  if (![metres,fittings].every(n=>Number.isFinite(n)&&n>=0)||!Number.isSafeInteger(fittings)) throw Error('请核对管长及管件数');
  const amounts=[metres,fittings,metres,fittings].map((qty,i)=>{
    if(qty===0)return 0;
    return Number.isFinite(rates?.[i])&&rates[i]>0?Math.round(qty*rates[i]*100)/100:null;
  });
  const sum=items=>items.includes(null)?null:Math.round(items.reduce((a,b)=>a+b,0)*100)/100;
  return {source:'20261027 外围管路核算表，链接价格库 D:G，历史预算单价，报价前复核',
    pipe:amounts[0],fittings:amounts[1],materials:sum(amounts.slice(0,2)),labor:sum(amounts.slice(2)),total:sum(amounts),unit:'元',missing:amounts.includes(null)?'待补价':null};
}

export function researchTools(dataDir) {
  const basis=knowledgeAvailable(dataDir)?createReferenceBasis(dataDir):null;
  const definitions=[
    {name:'membrane_pump_duty',description:'只筛单个运行点的南方泵曲线。flow 为 m³/h，head 为 m，泵壳耐压 pressure 为 bar，未知传0，连接形式未知传空字符串。共用泵双点筛选用 membrane_pump_shared_duty。',inputSchema:object(pumpPoint)},
    {name:'membrane_pump_shared_duty',description:'只在明确同一台泵兼生产和清洗且两个单泵运行点都已确认时使用。生产用 flow、head，清洗用 cipFlow、cipHead，单位分别为 m³/h、m。泵壳所需耐压 pressure 用 bar，未知传0，连接形式未知传空字符串。按同一曲线逐点筛选。每个候选的 dutyChecks 同列生产和清洗，q 为流量，head 为所需扬程，availableHead 为曲线扬程。',inputSchema:object({...pumpPoint,cipFlow:positive,cipHead:positive})},
    {name:'membrane_loop_estimate',description:'按20250912表核算一组标准内循环法兰和拷贝林预算量。仅适用已确认标准连接配置、已知阀数和壳数。实际用量以图纸核对。',inputSchema:object({material:text,pressure:text,size:text,shells:{type:'integer',minimum:1},valves:count})},
  ];
  const costs=path.join(dataDir,'knowledge','engineering-rates.json');
  if(process.env.ZHOUZHI_MEMBER_MODE!=='1'&&fs.existsSync(costs))definitions.push({
    name:'membrane_outer_pipe_budget',description:'按已知材质、管径、管长（米）、弯头及三通合计数量估算外围材料费和施工费。缺值先澄清。',inputSchema:object({material:text,size:text,metres:{type:'number',minimum:0},fittings:count})});
  if(knowledgeAvailable(dataDir))definitions.push({
    name:'membrane_research',description:'检索本地研发准则、工程案例、泵手册、选材、品牌配置及图纸文字。优先使用项目条件和已采用清单。历史值只供对照，冲突列出来源，OCR和图纸文字须核原件。每次用1至240字符查询一个主题，保留指定文件名和版本，多主题分开查。',inputSchema:object({query:{type:'string',minLength:1,maxLength:240}})});
  if(basis)definitions.push(...basis.definitions);
  return {definitions,validationIssues:()=>basis?.validationIssues()||[],basisSnapshot:()=>basis?.snapshot()||null,execute(name,args){
    if(!definitions.some(d=>d.name===name))throw Error('当前任务没有此工具');
    if(basis?.definitions.some(d=>d.name===name))return basis.execute(name,args);
    switch(name){
      case 'membrane_research': {
        if(!knowledgeAvailable(dataDir))throw Error('当前账号无法读取知识库');
        if(typeof args?.query!=='string'||!args.query.trim()||args.query.length>240)throw Error('请用1至240字符查询一个主题，保留指定文件名和版本，多主题分开查。');
        const search=knowledgeLookup(dataDir,{query:args.query,limit:3});
        const passages=lookupGraph(dataDir,args.query,5);
        const {counts}=caseScope(args.query);
        const hits=[...passages,...search.sources];
        const found=new Set(hits.map(s=>Number(s.title.normalize('NFKC').replace(/\s/g,'').match(/sw8040-8n40n1-v1h4\((\d+)\)/i)?.[1])).filter(Boolean));
        const warnings=(search.missingDocuments||[]).map(name=>'当前知识库未匹配《'+name+'》，请核对原件或版本，不能用其他资料代替。');
        const notes={8:'流程图有不同功率配置，须按图框与材料清单核对。',12:'增压泵组合、循环泵版本冲突，不自动选定扬程或功率。',18:'排列与输料扬程有不同记录。原方案按原通量、面积和时间只能完成351 m³滤液，未达360 m³目标。'};
        const historical=/标准方案|案例|图纸版本|版本冲突|SW8040/i.test(args.query.normalize('NFKC'));
        if(!counts.length&&!historical&&found.size)warnings.push('检索含其他项目的标准案例，须按对应图框、版本和工况复核，不直接套用。');
        for(const n of counts.length?counts:historical?found:[]){
          if(found.has(n)&&notes[n])warnings.push(n+'壳历史案例（SW8040-8N40N1-V1H4）'+notes[n]+'仅适用于该案例。');
          if(!found.has(n)&&counts.length===1&&!search.missingDocuments?.length&&(historical||/泵/.test(args.query)))warnings.push(n+'壳对应的 SW8040-8N40N1-V1H4 标准案例未在本次结果中命中。通用手册不能证明该案例的选型或工况，请核对项目原件。');
          if(!found.has(n)&&counts.length>1&&(historical||/对比|比较|冲突|分别/.test(args.query)||counts.some(k=>found.has(k))))warnings.push(n+'壳在本次结果中没有对应的标准案例，请单独检索，不跨案例补值。');
        }
        return basis.noteSearch({passages,sources:search.sources,warnings,scope:'案例只限对应配置。摘录可能截断同类设备，只能说明已见条目，未核完整原表不得断言仅有一台或一种功率。图纸文字不能单独证明数量。识别内容、历史单价及冲突项须复核。'});
      }
      case 'membrane_pump_duty':
      case 'membrane_pump_shared_duty': {
        const shared=name==='membrane_pump_shared_duty';
        const duties=shared?[{mode:'cip',q:args.cipFlow,head:args.cipHead}]:[];
        const scope=shared?'production-and-cip':'single-point';
        if(![args.flow,args.head,...duties.flatMap(d=>[d.q,d.head])].every(v=>Number.isFinite(v)&&v>0)||
            !Number.isFinite(args.pressure)||args.pressure<0||typeof args.connection!=='string')
          return {scope,candidates:[],engineeringApproved:false,status:'请核实每个单泵运行点的流量、扬程和耐压输入，资料缺失时待确认。'};
        const matches=pumpCandidates(args.flow,args.head,{requiredPressure:args.pressure||null,connection:args.connection,duties});
        // Present both operating points together, including when their flows coincide.
        // Keep the underlying catalogue and CAD evidence format unchanged.
        const candidates=shared?matches.map(c=>({...c,dutyChecks:[
          {mode:'production',q:c.q,head:args.head,availableHead:c.headAtDuty},...c.dutyChecks
        ]})):matches;
        return {scope,candidates,engineeringApproved:false,status:(shared?'同一型号分别核对生产与清洗。':'仅核对单点，无法据此确认共用泵。')+
          (candidates.length?'候选仍需核实介质、机封、耐压、转速及实际工作点。':'手册范围内无匹配候选，待确认，不外推。')};
      }
      case 'membrane_loop_estimate':return loopAllowance(args)??{status:'该组合缺少标准核算依据，待确认'};
      case 'membrane_outer_pipe_budget':{
        const rates=JSON.parse(fs.readFileSync(costs,'utf8'))[args.material.trim()+'|'+args.size.trim()];
        return outerPipeBudget(rates,args.metres,args.fittings);
      }
    }
  }};
}
