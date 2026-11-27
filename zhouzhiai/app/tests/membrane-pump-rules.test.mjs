import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import {evaluateGuidelineSelection,guidelineFields} from '../shared/membrane-guideline-selection.mjs';
import {pumpLoadEstimate} from '../shared/membrane-pump-rules.mjs';
import {equipmentLedger} from '../shared/membrane-equipment.mjs';
import {pumpCandidates,pumpManual,identifyPump,interpolatePump} from '../server/membrane-pump-evidence.mjs';
import {normalizeStepOne,describeStepOne,moduleTypes,engineeringKey} from '../shared/membrane-step-one.mjs';
const sel=x=>Object.fromEntries(Object.entries(x).map(([k,v])=>['sel_'+k,String(v)]));
const evaluate=(type,v={},r={})=>evaluateGuidelineSelection(type,v,sel(r));
const check=(r,id)=>r.checks.find(c=>c.id===id);
const near=(a,b)=>assert(Math.abs(a-b)<1e-8,`${a} != ${b}`);

test('陶瓷输料同位35m、跨层未知不套固定扬程；生产与清洗两工况分别保留',()=>{
 const v={C8:'批次式',F7:'50',F10:'CC40-37-4'},r={totalArea:100,averageFactor:4,twofoldFlux:80,remoteFeed:'否',feedHead:30,feedFlow:40,groups:1,remoteCIP:'否',holdUp:3,cipPermeate:40,cipFlow:70,feedCipShared:'是'};
 let o=evaluate('陶瓷超滤',v,r);
 assert(check(o,'pump-feed-head').blocking);assert.equal(check(o,'pump-feed-head').value,35);
 assert.equal(check(o,'pump-cip-combined').value,80);assert(check(o,'pump-cip-combined').blocking);
 assert.equal(check(o,'pump-shared-flow').value,80);assert(check(o,'pump-shared-flow').blocking);
 assert.equal(check(o,'pump-shared-curve').duties.length,2);assert.equal(o.pumpSelection.duties.find(d=>d.role==='cip').requiredHead,20);
 r.remoteFeed='是';o=evaluate('陶瓷超滤',v,r);assert.equal(check(o,'pump-feed-head').value,null);
 delete r.holdUp;o=evaluate('陶瓷超滤',v,r);assert.equal(check(o,'pump-cip-combined').value,null);
});
test('陶瓷两支串联的表内扬程不重复乘串联数，打渣不套示例功率',()=>{
 const o=evaluate('陶瓷超滤',{F10:'CC40-37-4'}, {elementsPerGroup:122,series:2,deadVolume:5,drainMinutes:2});
 const loop=o.pumpSelection.duties.find(d=>d.role==='loop'),drain=o.pumpSelection.duties.find(d=>d.role==='drain');
 near(loop.requiredFlow,512.4);assert.equal(loop.requiredHead,28);assert.equal(drain.requiredFlow,150);assert.equal(drain.ratedPower,null);assert.equal(drain.requiredHead,null);
});
test('管式循环流量按并联支路、总压损按串联及物料密度；未知不默认清水',()=>{
 const v={F10:'08-C200-3000-FRP',C8:'批次式',F7:'50'},r={velocity:3,elementsPerGroup:12,selectedSeries:6,unitLoss:1,otherLoss:.2,finalDensity:1100,selectedLoop:100,loopHead:30,commonPressure:1.5,remoteFeed:'否',feedHead:25};
 let o=evaluate('管式膜',v,r),loop=o.pumpSelection.duties.find(d=>d.role==='loop');
 near(loop.requiredFlow,368*Math.PI*.008**2/4*3*3600*2);near(loop.requiredHead,6.2e5/(1100*9.80665));assert(check(o,'pump-tubular-loop-head').blocking);
 delete r.finalDensity;o=evaluate('管式膜',v,r);assert.equal(o.pumpSelection.duties.find(d=>d.role==='loop').requiredHead,null);
 r.elementsPerGroup=13;o=evaluate('管式膜',v,r);assert.equal(check(o,'pump-tubular-loop-flow').value,null);
 r.elementsPerGroup=12;r.series=5;o=evaluate('管式膜',v,r);assert(check(o,'pump-tubular-series-input').blocking);assert.equal(check(o,'pump-tubular-loop-flow').value,null);
});
test('管式清洗扬程保持待确认，中空内压式与DTRO均不借卷式扬程',()=>{
 const tube=evaluate('管式膜',{}, {holdUp:1,cipPermeate:12,cipFlow:25});
 assert.equal(tube.pumpSelection.duties.find(d=>d.role==='cip').requiredFlow,24);
 assert.equal(tube.pumpSelection.duties.find(d=>d.role==='cip').requiredHead,null);
 const uf=evaluate('中空超滤',{}, {ufSide:'内压式',cipModules:56});assert.equal(uf.pumpSelection,null);
 const dt=evaluate('DTRO',{}, {cipFlow:1,cipHead:100});assert.equal(dt.pumpSelection.duties[0].requiredHead,null);assert.equal(dt.pumpSelection.duties[0].requiredFlow,null);
});
test('中空逐品牌CEB单泵流量与台数分开，清洗按同时参与的56支而非项目总数',()=>{
 const o=evaluate('中空超滤',{}, {ufSide:'外压式',brand:'DuPont',cleanMode:'CEB',bwArea:4312,cipModules:56,remoteCIP:'否',remoteBackwash:'否'}),d=o.pumpSelection.duties;
 near(d.find(d=>d.role==='backwash').requiredFlow,258.72);assert.equal(d.find(d=>d.role==='backwash').requiredCount,2);
 assert.equal(d.find(d=>d.role==='cip').requiredFlow,84);assert.equal(d.find(d=>d.role==='cip').requiredHead,20);assert.equal(d[0].preferredPumpType,'单级离心泵');
});
test('CEB面积×LMH已是L/h，不重复乘1000；EFM保持原50L换算，未知药剂口径无结果',()=>{
 const r={ufSide:'外压式',cleanMode:'CEB',bwArea:100,dosePPM:800,dosePercent:12,doseBasis:'是',basis:'明确药剂浓度口径的验证数据',remoteDose:'否'};
 let o=evaluate('中空超滤',{},r);near(check(o,'uf-dose').value,50);assert.equal(check(o,'uf-dose-head').value,30);
 r.cleanMode='EFM';r.cipModules=56;r.dosePPM=2000;o=evaluate('中空超滤',{},r);near(check(o,'uf-dose').value,700);
 r.remoteDose='是';o=evaluate('中空超滤',{},r);assert.equal(check(o,'uf-dose-head').value,null);
 r.doseBasis='待确认';o=evaluate('中空超滤',{},r);assert.equal(check(o,'uf-dose').value,null);
});
test('各主泵负荷系数来源明确，手填0/0.65保留，非法数值不能被默认值掩盖',()=>{
 for(const i of [1,2,3,4])assert.equal(pumpLoadEstimate(i,'').value,.8);
 for(const i of [0,5,6,7,8])assert.equal(pumpLoadEstimate(i,'').value,1);
 assert.equal(pumpLoadEstimate(3,'0.65').value,.65);assert.equal(pumpLoadEstimate(3,'0').value,0);assert.equal(pumpLoadEstimate(3,'bad').value,null);
 const e=equipmentLedger({}, {}, {pump1Power:'10',pump1Count:'1',pump1Standby:'1',pump1Hours:'8'}).rows[1];
 assert.equal(e.installedPower,20);assert.equal(e.loadPower,8);assert.equal(e.energy,64);assert(e.loadEstimated);assert(e.loadSource.includes('32页'));
});
test('泵候选必须同时满足所给生产/清洗两个QH点，表外清洗点不外推',()=>{
 const first=pumpManual.models.find(m=>m.points.length>3),q=first.points[2][0],head=first.points[2][1]*.5;
 const options=pumpCandidates(q,head,{duties:[{mode:'cip',q,head}]});assert(options.length);
 for(const o of options){assert.equal(o.dutyChecks.length,1);assert(o.dutyChecks[0].availableHead>=head);const identity=identifyPump(o.model);near(interpolatePump(identity.entry.points,q),o.headAtDuty);}
 assert.equal(pumpCandidates(q,head,{duties:[{q:1e9,head:30}]}).length,0);
 assert.equal(pumpCandidates(q,head,{requiredPressure:63}).length,0);
 assert.equal(pumpCandidates(q,head,{duties:[{q,head:null}]}).length,0);
});
test('泵规则进入步骤一描述供AI/后端使用，按模块保存不跨节点联动，模块列表保持原样',()=>{
 const fixture=JSON.parse(fs.readFileSync(new URL('./fixtures/membrane-project-equipment.json',import.meta.url)));
 fixture.values.F5='2';const first=fixture.processRoutes.nodes[0];first.type='陶瓷超滤';first.review.values=sel({feedHead:35,remoteFeed:'否'});
 const second=structuredClone(first);second.id='route-00000000-0000-0000-0000-000000000002';second.type='管式膜';second.review.values=sel({feedHead:25,remoteFeed:'否'});fixture.processRoutes.nodes=[first,second];
 const d=normalizeStepOne(fixture),description=describeStepOne(d);assert.equal(description.orderedModules[0].selectionReview.pumpSelection.duties[0].requiredHead,35);assert.equal(description.orderedModules[1].selectionReview.pumpSelection.duties[0].requiredHead,25);
 const old=engineeringKey(d);d.processRoutes.nodes[0].review.values.sel_feedHead='36';assert.notEqual(engineeringKey(d),old);assert.equal(d.processRoutes.nodes[1].review.values.sel_feedHead,'25');
 assert.deepEqual(moduleTypes,['多介质预处理','中空超滤','陶瓷超滤','管式膜','DTRO','卷式纳滤','卷式反渗透','螯合树脂','电渗析','双极膜','冷冻结晶','MBR','EDI','高密池','板框']);
 for(const type of moduleTypes){const keys=guidelineFields(type).map(f=>f.key);assert.equal(keys.length,new Set(keys).size);}
});
