import {buildProjectEquipment} from './membrane-project-equipment.mjs';
import {normalizeStepOne} from '../shared/membrane-step-one.mjs';
export function projectMeasurementEvidence(project){
  const draft=normalizeStepOne(project.stepOne?.draft||{});
  const result=[];
  const add=(location,quote)=>result.push({sourceId:'P'+(result.length+1),kind:'project',title:project.name,revision:project.stepOne?.revision||0,location,quote});
  for(const [index,node] of (draft.processRoutes?.nodes||[]).slice(0,Number(draft.values.F5)||0).entries()){
    if(!['卷式纳滤','卷式反渗透'].includes(node.type))continue;
    const ledger=buildProjectEquipment(draft,node);
    const location='流程 '+(index+1)+' · '+node.type;
    const points=Object.values(ledger.pressureDuties||{});
    if(!points.length)add(location,'本流程尚无适用的测点水力计算结果。');
    for(const point of points){
      const pressure=point.workingBar===null?'待确认':Number(point.workingBar.toFixed(3))+' bar(g)';
      add(location+' · '+point.label,'工作压力 '+pressure+'；量程 '+(point.range?.text||'待确认')+'。'+point.reason+'\n依据 '+JSON.stringify(point.sources));
    }
  }
  if(!result.length)add('工艺路线','本项目尚无可读取的卷式压力膜测点。');
  return result;
}
