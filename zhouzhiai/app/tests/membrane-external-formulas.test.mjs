import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import {hasExternalFormulaReferences} from '../server/membrane-step-one-template.mjs';

test('orphan external-link metadata and literal text do not imply an external formula',async()=>{
 const zip=new JSZip();
 zip.file('xl/workbook.xml','<workbook><externalReferences><externalReference r:id="rId8"/></externalReferences></workbook>');
 zip.file('xl/externalLinks/externalLink1.xml','<externalLink><definedName name="old">[1]Old!A1</definedName></externalLink>');
 zip.file('xl/worksheets/sheet1.xml','<worksheet><c r="A1"><f>SUM(B1:B3)</f></c><c r="A2"><f>"[1]Old!A1"</f></c></worksheet>');
 const before=await zip.file('xl/worksheets/sheet1.xml').async('string');
 assert.equal(await hasExternalFormulaReferences(zip),false);
 assert.equal(await zip.file('xl/worksheets/sheet1.xml').async('string'),before);
});

test('real external references remain visible in cells, names, validation, charts and INDIRECT',async()=>{
 for(const [part,xml] of [
  ['xl/worksheets/sheet1.xml','<worksheet><f>[1]Sheet1!$A$1</f></worksheet>'],
  ['xl/worksheets/sheet1.xml',"<worksheet><f>'[1]A''B'!$A$1</f></worksheet>"],
  ['xl/workbook.xml','<workbook><definedName name="Rate">[1]!Rate</definedName></workbook>'],
  ['xl/worksheets/sheet1.xml','<worksheet><formula1>\'[Source.xlsx]Rates\'!A1:A4</formula1></worksheet>'],
  ['xl/charts/chart1.xml','<c:chart><c:f>[2]Sheet1!$A$1:$A$3</c:f></c:chart>'],
  ['xl/worksheets/sheet1.xml','<worksheet><f>INDIRECT("\'[1]Source\'!A1")</f></worksheet>'],
 ]){
  const zip=new JSZip();zip.file(part,xml);
  assert.equal(await hasExternalFormulaReferences(zip),true,xml);
  assert.equal(await zip.file(part).async('string'),xml,'read-only inspection');
 }
});
