// Each group describes one side of a junction in the validated batch coil graph.
// Keep the customer return, the CIP tank and the regulating valve as boundaries.
const sections = {
  retBefore: ['retHeader__retCV'],
  retAfter: ['retCV__retSelector'],
  retBoundary: ['customer-return'],
  product: ['perSelector__perProduct', 'product-out'],
  cleaning: ['cip-in', 'cipSelect__suction'],
  perReturn: ['perSelector__perCip', 'perCip__cipTank'],
  retReturn: ['retSelector__retCip', 'retCip__cipTank'],
};

export const branchSourceKnown = pipe => !/自动参考选径；|本模块案例选径；|CIP工况参考选径；/.test(pipe.source || '');

// The membrane separates the pressure zones. A grade used to look up wall
// thickness on the permeate side is not evidence of that branch's rating.
export const provisionalPermeateGrade = pipe =>
  (pipe.linkInfo?.stream==='permeate'||/^(?:perHeader__|perCheck__|perSelector__|perProduct__|perCip__|product-out$)/.test(pipe.link||'')) &&
  !branchSourceKnown(pipe);

function rating(records) {
  const grades = [...new Set(records.map(p => p.pressure))];
  return grades.length ? {grade: grades.length === 1 ? grades[0] : null, conflict: grades.length > 1,
    sources: records.map(p => ({pipeId:p.id, link:p.link, pressure:p.pressure, source:p.source}))} : null;
}

export function branchRatings(graph, detail, review = {}) {
  if (!graph?.connections?.some(e => e.from === 'retHeader' && e.to === 'retCV')) return {};
  const pipes = detail.pipes.filter(p => p.source && p.graphPresent !== false && p.linkInfo &&
    graph.connections.some(e=>e.from===p.linkInfo.from && e.to===p.linkInfo.to) &&
    /^PN[1-9]\d*(?:\.\d+)?$/.test(p.pressure));
  const result = {};
  for (const [key,links] of Object.entries(sections)) {
    let records = pipes.filter(p => links.includes(p.link) && (key === 'retBefore' || branchSourceKnown(p)));
    if (key === 'retBefore' && !records.length) records = pipes.filter(p => p.link === 'loop-return');
    const value = rating(records);
    if (value) result[key] = value;
  }
  // The existing worksheet input is a declared CIP supply rating only.
  const explicit = String(review.pipeCleaningPN || '').match(/^(?:PN)?([1-9]\d*(?:\.\d+)?)$/);
  if (explicit && graph.nodes?.some(n => n.id === 'cipSelect')) {
    const sources = result.cleaning?.sources || [];
    result.cleaning = rating([...sources.map(p=>({...p,id:p.pipeId})), {
      pressure:'PN'+explicit[1], source:'项目清洗供液段压力等级', link:'cip-in'
    }]);
  }
  return result;
}

export const branchByColumn = {K:'product',P:'cleaning',Q:'perReturn',R:'retReturn'};
export const branchByPart = {perProduct:'product',cipSelect:'cleaning',perCip:'perReturn',retCip:'retReturn'};

export function retentateRatingText(ratings) {
  const show = r => r?.conflict ? '等级冲突' : r?.grade || '待确认';
  if (!ratings.retBefore && !ratings.retAfter && !ratings.retBoundary) return '';
  const sections = ['阀前'+show(ratings.retBefore), '阀后总管'+show(ratings.retAfter)];
  if (ratings.retBoundary) sections.push('客户回流接口'+show(ratings.retBoundary));
  return sections.join('，');
}
