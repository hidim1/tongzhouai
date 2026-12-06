// Contract for the single-loop batch drawing only. A path via the other
// membrane outlet or the customer's tank cannot substitute for a direct leg.
export const dischargeReview = '批末收料、冲洗排放和清洗罐排污须分别核对去向与阀位，当前图未确认批末完整通路。';

export function checkBatchPaths(graph, check) {
  const {bags, shells, seriesBooster} = graph.decision.budget;
  const nodes = new Map(graph.nodes.map(n => [n.id,n]));
  const label = id => nodes.get(id)?.name || nodes.get(id)?.tag || id;
  const edges = new Map();
  for (const e of graph.connections) {
    const key = e.from + '>' + e.to;
    if (edges.has(key)) throw Error('重复连接 '+key);
    edges.set(key,e);
  }
  // Insertion-relative nozzle positions for the two native CAD symbols.
  function port(id,other,point,inlet){
    const node=nodes.get(id);
    if(node?.kind!=='membrane'&&node?.symbol!=='袋式过滤器')return;
    const offset=node.kind==='membrane'
      ? (inlet?[-15,-8.4375]:other==='perHeader'?[0,8.4375]:[15,-8.4375])
      : (inlet?[-3.67697546,11.19690019]:[0,0]);
    const nozzle=other===id+'Vent'?[0,13.56281731]:offset;
    check(label(id)+' 与 '+label(other)+' 的管口位置',
      Math.abs(point[0]-node.x-nozzle[0])<1e-5 && Math.abs(point[1]-node.y-nozzle[1])<1e-5);
  }
  function route(stream, ...path) {
    for (let i=1;i<path.length;i++) {
      const from=path[i-1], to=path[i], key=from+'>'+to, e=edges.get(key);
      check(label(from)+' → '+label(to)+' 的方向、介质和连接',
        !!e && e.stream===stream && !!e.measurement===(stream==='instrument'));
      port(from,to,e.points[0],false);
      port(to,from,e.points.at(-1),true);
      edges.delete(key);
    }
  }
  const material=(...ids)=>route('material',...ids);
  const signal=(...ids)=>route('instrument',...ids);
  check('并联过滤器及膜壳数量有效',Number.isInteger(bags)&&bags>=1&&bags<=6&&Number.isInteger(shells)&&shells>=1&&shells<=12);
  check('过滤器数量与并联配置一致',graph.nodes.filter(n=>n.symbol==='袋式过滤器').length===bags);
  material('feedTank','feedSelect','suction','feedPump','guardIn');
  route('clean','cipTank','cipBottom','cipY','cipSelect','suction');
  for(let i=0;i<bags;i++){
    material('guardIn','bag'+i,'guardOut');
    material('bag'+i,'bag'+i+'Vent');
  }
  material('guardOut','booster',...(seriesBooster?['booster2']:[]),'loopMix','loopPump','feedHeader');
  for(let i=0;i<shells;i++){
    material('feedHeader','shell'+i,'retHeader');
    route('permeate','shell'+i,'perHeader');
  }
  material('retHeader','loopMix');
  material('retHeader','retCV','retSelector','retFeed','feedTank');
  material('retSelector','retCip','cipTank');
  material('retSelector','retDischarge','retOutlet');
  route('permeate','perHeader','perCheck','perSelector','perProduct','perOutlet');
  route('permeate','perSelector','perCip','cipTank');
  route('drain','cipBottom','cipDrain','drainOutlet');
  for(const [from,to] of [['guardIn','feedPI'],['guardOut','filterPI'],['feedHeader','memInPI'],['retHeader','memOutPI'],['retHeader','memTT'],['perSelector','perFIT'],['cipTank','cipLevel']]) signal(from,to);
  for(const pump of graph.nodes.filter(n=>n.kind==='pump')) signal(pump.id,pump.id+'-vfd');
  check('无未经核对的额外连接'+(edges.size?' '+[...edges.keys()].join('、'):''),!edges.size);
  for(const [mode,name,open,closed] of [
    ['production','生产',['feedSelect','retCV','retFeed','perCheck','perProduct'],['cipSelect','retCip','perCip','cipDrain','retDischarge']],
    ['cip','循环清洗',['cipSelect','retCV','retCip','perCheck','perCip'],['feedSelect','retFeed','perProduct','cipDrain','retDischarge']]
  ]){
    for(const id of [...open,...closed]){
      const valve=nodes.get(id);
      check(name+'时'+label(id)+(open.includes(id)?'应连通':'应隔离'),
        valve?.kind==='valve' && Array.isArray(valve.states) && valve.states.includes(mode)===open.includes(id));
    }
  }
}
