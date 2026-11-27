import {coilProductSpec} from '../shared/membrane-coil-selection.mjs';

// 100 psi in bar. Round the design requirement, never a confirmed rating.
const barPerHundredPsi = 6.89475729316836;

// R&D guideline IV.1 assigns housing pressure according to process duty.
// The practical case illustrates one 600 psi housing at 40 bar; neither
// source defines a conversion from system pressure to a catalogue class.
export function coilCostSpecs(values, review) {
  const selected = coilProductSpec(values, review);
  const confirmed = selected === '膜芯型号待确认' ? '' : selected;
  const element = String(review.bom29Model || '').trim() || confirmed;
  const familyCodes = String(element || values.F10 || '').match(/(?<!\d)(10038|8040|8038|8338|6338|4040|2540)(?!\d)/g) || [];
  const families = [...new Set(familyCodes)];
  const family = families.length === 1 ? families[0] : '';
  const cores = Number(review.cores);
  const hasCores = Number.isSafeInteger(cores) && cores > 0;
  const design = Number(values.F14);
  const rated = Number(review.housingRating);
  let designModel = '';
  const details = [];
  if (!family) details.push('尺寸待确认');
  if (!hasCores) details.push('装芯数待确认');
  if (Number.isFinite(rated) && rated > 0 && review.housingBasis?.trim()) {
    details.push('额定' + rated + ' bar');
    if (design > rated) details.push('低于设计压力');
  } else {
    if (Number.isFinite(design) && design > 0) {
      const requiredPsi = 100 * Math.ceil(design / barPerHundredPsi);
      if (family && hasCores) designModel = family + '-' + cores + '-' + requiredPsi + 'psi';
      else details.push('选型耐压≥' + requiredPsi + ' psi');
    } else {
      details.push('额定档待确认');
    }
  }
  const size = family && hasCores ? family + '-' + cores : family || (hasCores ? '每壳' + cores + '芯' : '膜壳');
  return {
    element: element || family || '膜元件规格待确认',
    housing: review.bom30Model?.trim() || designModel || size + '（' + details.join('，') + '）'
  };
}
