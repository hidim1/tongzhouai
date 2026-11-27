export const uploadAccept='.doc,.docx,.pptx,.xlsx,.pdf,.txt,.md,.csv,.png,.jpg,.jpeg,.dwg,.dxf,.step,.stp,.iges,.igs,.sldprt,.sldasm';
export const uploadMaxBytes=30*1024*1024;
const extensions=new Set(uploadAccept.split(','));
export function uploadNameAllowed(name){return typeof name==='string'&&extensions.has(name.slice(name.lastIndexOf('.')).toLowerCase());}
export function validateUploads(files){
 if(!files?.length)throw Error('请先选择要上传的资料。');
 if(files.length>12)throw Error('每次最多上传12份资料，请分批添加。');
 if(files.some(f=>!uploadNameAllowed(f.name)))throw Error('包含暂不支持的文件类型，请选择文档、表格、图片或支持的图纸文件。');
 if(files.some(f=>!Number.isFinite(f.size)||f.size<0||f.size>uploadMaxBytes))throw Error('单份资料不能超过30 MB，请压缩或拆分后上传。');
}
