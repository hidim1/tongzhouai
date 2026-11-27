import path from 'node:path';import {createHash} from 'node:crypto';
import {readPart,tags} from './office-package.mjs';
const imageType='http://schemas.openxmlformats.org/officeDocument/2006/relationships/image';
export function embeddedImageDimensions(bytes){
 if(bytes.length>=33&&bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))&&bytes.subarray(12,16).toString()==='IHDR'&&bytes.subarray(-8,-4).toString()==='IEND')return{width:bytes.readUInt32BE(16),height:bytes.readUInt32BE(20),extension:'png',contentType:'image/png'};
 if(bytes.length>=4&&bytes[0]===255&&bytes[1]===216&&bytes.at(-2)===255&&bytes.at(-1)===217){
  let at=2;while(at+4<=bytes.length){if(bytes[at++]!==255)break;while(bytes[at]===255)at++;const marker=bytes[at++];if(marker===0xd9||marker===0xda)break;if(marker===0x01||marker>=0xd0&&marker<=0xd7)continue;const length=bytes.readUInt16BE(at);if(length<2||at+length>bytes.length)break;if([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(marker)&&length>=8)return{height:bytes.readUInt16BE(at+3),width:bytes.readUInt16BE(at+5),extension:'jpg',contentType:'image/jpeg'};at+=length;}
 }
 throw Error('替换素材必须是可核查的PNG或JPEG原图');
}
export async function replaceSlideImage(zip,part,op,{resolveImage,types}){
 if(typeof resolveImage!=='function'||typeof op.imageFileId!=='string'||!op.imageFileId.trim())throw Error('请提供本轮获准图片ID，不能使用任意路径或网址');
 const $=await readPart(zip,part),pictures=tags($,'pic').filter((_i,n)=>tags($,'cNvPr',$(n)).first().attr('id')===op.elementId);if(pictures.length!==1)throw Error('指定的原生图片元素不存在或不唯一');
 const pic=pictures.first(),blips=tags($,'blip',pic),crop=tags($,'srcRect',pic);if(blips.length!==1||tags($,'tile',pic).length||tags($,'custGeom',pic).length||tags($,'prstGeom',pic).toArray().some(n=>$(n).attr('prst')!=='rect')||crop.toArray().some(n=>Object.values(n.attribs||{}).some(v=>Number(v)!==0)))throw Error('此图片含裁切或复杂填充，不能直接换图而改变可见内容');
 const blip=blips.first(),attributes=blip[0].attribs||{},embed=Object.keys(attributes).find(k=>k.endsWith(':embed')),linked=Object.keys(attributes).some(k=>k.endsWith(':link'));if(!embed||linked)throw Error('只支持替换已嵌入的原生图片，不处理外部链接');
 const relPart=path.posix.dirname(part)+'/_rels/'+path.posix.basename(part)+'.rels',rels=await readPart(zip,relPart),old=rels('Relationship').filter((_i,n)=>rels(n).attr('Id')===blip.attr(embed));if(old.length!==1||old.attr('Type')!==imageType||old.attr('TargetMode')==='External')throw Error('原图片引用无效或为外部资源');
 const target=old.attr('Target')||'',oldPart=target.startsWith('/')?target.slice(1):path.posix.normalize(path.posix.join(path.posix.dirname(part),target));if(!/^ppt\/media\/[^/]+\.(png|jpe?g)$/i.test(oldPart)||!zip.file(oldPart))throw Error('原图片不是受支持的嵌入PNG或JPEG');
 const resolved=await resolveImage(op.imageFileId),bytes=resolved?.bytes;if(!Buffer.isBuffer(bytes)||!bytes.length||bytes.length>12*1024*1024)throw Error('替换图片为空或超过12MB');
 const info=embeddedImageDimensions(bytes);if(!info.width||!info.height||info.width>16384||info.height>16384)throw Error('替换图片尺寸无效或过大');
 const ext=tags($,'ext',tags($,'xfrm',pic).first()).first(),width=Number(ext.attr('cx')),height=Number(ext.attr('cy'));if(!(width>0&&height>0)||Math.abs(info.width/info.height/(width/height)-1)>.001)throw Error('新图与原图片框比例不一致，请确认如何调整；不会拉伸、裁切或擅自改版式');
 const imageSha256=createHash('sha256').update(bytes).digest('hex'),media='ppt/media/zhouzhi-'+imageSha256+'.'+info.extension;
 if(zip.file(media)&&!(await zip.file(media).async('nodebuffer')).equals(bytes))throw Error('已有图片资源指纹不一致');
 let relId='zhouzhiImage1',index=1;const ids=new Set(rels('Relationship').toArray().map(n=>rels(n).attr('Id')));while(ids.has(relId))relId='zhouzhiImage'+(++index);
 // A new relationship for this picture alone preserves every other picture
 // sharing the original media or even the same slide-local relationship ID.
 zip.file(media,bytes);rels('Relationships').append('<Relationship Id="'+relId+'" Type="'+imageType+'" Target="'+path.posix.relative(path.posix.dirname(part),media)+'"/>');blip.attr(embed,relId);
 if(!types('Override').toArray().some(n=>types(n).attr('PartName')==='/'+media))types('Types').append('<Override PartName="/'+media+'" ContentType="'+info.contentType+'"/>');
 zip.file(part,$.xml());zip.file(relPart,rels.xml());zip.file('[Content_Types].xml',types.xml());
 return{imageFileId:op.imageFileId,imageSha256,width:info.width,height:info.height,preservedFrame:true};
}
