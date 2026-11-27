import {hasPressureMeasurementRange} from './membrane-pressure-instrument.mjs';

function temperatureSpan(clause) {
  const match = /^(?:(?:量程|测量范围)[:：]?\s*)?([+−-]?\d+(?:\.\d+)?)\s*(?:[-–—~～]|至)\s*([+−-]?\d+(?:\.\d+)?)\s*(?:℃|°C)$/i.exec(clause);
  return match && Number(match[1].replace('−','-')) < Number(match[2].replace('−','-'));
}

// A proposed CIP level signal can stay in CAD and the interlock record without
// creating a separately supplied instrument in the cost list.
export function costListIncludes(entry) {
  if (entry.confirmedRowId) return true;
  if (entry.levelSupplyScope) return entry.levelSupplyScope === 'separate';
  if (!entry.partIds?.includes('cipLevel') && !(entry.quantityMode === 'source-drawing-count' && /液位/.test(entry.name))) return true;
  const supply = entry.inputDeclaration;
  if (supply?.state !== '配置' || !(supply.quantity > 0)) return false;
  const source = supply.source?.trim() || '';
  return /独立供货|单独供货|单独采购|单列供货/.test(source) &&
    !/未确认|待确认|[不未非无待][^，。；;]{0,8}(?:独立|单独|单列)|待定|客户供|客户提供|甲供|罐体自带|成套内含/.test(source);
}

// Render the cost sheet's B column. Detailed design and unselected candidates
// remain in the project's equipment ledger for review and CAD engineering notes.
export function selectedCostSpec(name, value) {
  if (name === '膜壳') {
    // Only the project formatter uses these qualifiers. Never split a part
    // number that already carries the selected dimensions and pressure.
    const details = /^([^（）]+)（([^（）]+)）$/.exec(String(value ?? ''));
    if (details && /待确认|低于设计压力/.test(details[2])) {
      const size = details[1] === '膜壳' ? '' : details[1];
      const ratings = details[2].split('，').filter(s => /^(额定|选型耐压)/.test(s) && !s.includes('待确认'));
      return [size, ...ratings].filter(Boolean).join('，');
    }
  }
  const measuring = /压力表|温度计|压力传感器|温度传感器|液位/.test(name);
  const clauses = [];
  for (let part of String(value ?? '').split(/[；;，\n]/u)) {
    part = part.trim();
    if (!part || /待确认|待核|待选|待定|候选|参考|排除|禁用|冲突|不一致|不能|按工况|或/.test(part)) continue;
    if (/^(本阀选型压力|阀前|阀后|客户.*接口|生产工况计算|设计依据)/.test(part)) continue;
    if (/压力表|压力传感器|压力变送器/.test(name) && !hasPressureMeasurementRange(part)) continue;
    if (/温度计|温度表|温度传感器|温度变送器/.test(name) && !temperatureSpan(part)) continue;
    if (measuring && /^(管段耐压|图示耐压|承压要求|承压参考|额定PN)/i.test(part)) continue;
    if (/^(按本模块工艺设计|按设计)$/.test(part)) part = '按设计';
    part = part.replace(/^单袋生产流量\s*/, '').replace(/(\d)\s+(kW|m³\/h|m³)$/i,'$1$2').replace(/（准则要求）$/,'');
    if (!clauses.includes(part)) clauses.push(part);
  }
  if (!clauses.length && /阀|流量(?:计|仪|传感器|测点|监测)/.test(name)) return '按设计';
  if (!clauses.length && name === '框架' && value === '结构尺寸待确认') return '按设计';
  return clauses.join('，');
}

export function projectCostSpec(entry) {
  const raw = entry.costSpec ?? entry.model ?? '';
  if (entry.confirmedRowId) return raw;
  const selected = selectedCostSpec(entry.name, raw);
  const declared = entry.inputDeclaration?.model?.trim();
  if (declared && raw.startsWith(declared)) {
    const normalized = selectedCostSpec(entry.name, declared);
    if (normalized && normalized === declared.split(/[；;，\n]/u).map(s=>s.trim()).join('，') &&
        selected.startsWith(normalized)) {
      return declared + selected.slice(normalized.length);
    }
  }
  return selected;
}
