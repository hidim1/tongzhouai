import path from 'node:path';import {createRequire} from 'node:module';import {RUNTIME} from './config.mjs';
let context;
export function officeTextMeasurer(font='Microsoft YaHei',points=11,bold=false){
 if(!context){const require=createRequire(path.join(process.env.ZHOUZHI_PRESENTATION_RUNTIME||RUNTIME,'node/package.json'));const {createCanvas}=require('@napi-rs/canvas');context=createCanvas(1,1).getContext('2d');}
 const css=`${bold?'bold ':''}${points*96/72}px "${font}", "Arial Unicode MS", "Noto Sans CJK SC", sans-serif`;
 return character=>{context.font=css;return context.measureText(character).width*1.06;};
}
