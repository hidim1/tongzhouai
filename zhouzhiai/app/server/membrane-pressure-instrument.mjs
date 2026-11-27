export const pressureInstrumentTypes = new Set(['PI', 'PT', 'PIT']);

// Read an explicit range, with its unit, from a specification clause.
// PN, single pressure values, model digits and overload ratings are not ranges.
const range = /^(?:(?:量程|测量范围)\s*:?\s*)?([+\-−]?\d+(?:\.\d+)?)\s*(?:[-–—~～]|至)\s*([+\-−]?\d+(?:\.\d+)?)\s*(?:kpa|mpa|pa|bar|psi)(?:\s*\((?:a|g|abs|表压|绝压)\))?$/i;

export function hasPressureMeasurementRange(...specifications) {
  return specifications.some(specification => String(specification ?? '')
    .normalize('NFKC').split(/[;,\n]/)
    .map(clause => range.exec(clause.trim()))
    .some(match => match && Number(match[1].replace('−', '-')) < Number(match[2].replace('−', '-'))));
}
