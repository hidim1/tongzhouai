import test from 'node:test';import assert from 'node:assert/strict';
import {wrapOfficeText} from '../server/office-text-wrap.mjs';import {presentationTextLines,measurePresentationCharacter} from '../server/presentation-text-layout.mjs';import {canvasPresentationSchema,presentationReviewSchema} from '../server/preview-design-schema.mjs';
test('mixed-script PPT wrapping reserves observed quarter-em boundaries without adding characters or changing other formats',()=>{
 const source='甲A1乙B2丙',measure=()=>10;assert.deepEqual(wrapOfficeText(source,70,measure),[source]);
 const lines=presentationTextLines(source,78,20,measure,{mixedScriptSpacing:true});assert.deepEqual(lines,['甲A1乙B2','丙']);assert.equal(lines.join(''),source);
 assert.deepEqual(presentationTextLines(source,78,20,measure,{mixedScriptSpacing:false}),[source]);
 for(const text of ['alpha 0021 11.62 kg','甲 A1 乙 B2 丙','001\n\n002'])assert.deepEqual(presentationTextLines(text,100,20,measure,{mixedScriptSpacing:true}),presentationTextLines(text,100,20,measure,{mixedScriptSpacing:false}));
});
test('Songti Latin fallback measurement uses the larger observed font width without changing the saved typeface',()=>{
 const ctx={font:'',measureText:()=>({width:ctx.font.includes('Arial Unicode MS')?12:10})};assert.equal(measurePresentationCharacter(ctx,'A',{font:'Songti SC',fontSize:28,macLatinFallback:true}),12);assert.equal(measurePresentationCharacter(ctx,'A',{font:'Songti SC',fontSize:28}),10);assert.equal(measurePresentationCharacter(ctx,'甲',{font:'Songti SC',fontSize:28,macLatinFallback:true}),10);
});
test('PPT creation and actual-page repair schemas enforce the runtime readable font boundary',()=>{
 const elements=canvasPresentationSchema.properties.slides.items.properties.elements.items.anyOf,repairElements=presentationReviewSchema.properties.repairs.items.properties.elements.items.anyOf;
 for(const list of [elements,repairElements])for(const kind of ['text','table']){const field=list.find(v=>v.properties.kind.enum.includes(kind)).properties.fontSize;assert.deepEqual(field,{type:'number',minimum:20,maximum:100});}
});
