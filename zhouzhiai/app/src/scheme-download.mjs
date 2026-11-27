const types={docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'};
export async function prepareSchemeDownload(url,name,{fetch:request=globalThis.fetch,URL:urls=globalThis.URL}={}){
 if(!/^\/api\/preview\/outputs\/[a-zA-Z0-9_-]+$/.test(url))throw Error('方案资料下载地址无效');
 const safeName=String(name||'方案资料.docx').replace(/[\\/:*?"<>|\x00-\x1f\x7f]/g,'_'),extension=safeName.split('.').at(-1).toLowerCase(),type=types[extension];if(!type)throw Error('方案资料格式无效');
 const response=await request(url,{credentials:'same-origin',redirect:'error',cache:'no-store'});if(!response.ok){let message='方案资料下载失败，请重试';try{message=(await response.json()).error||message;}catch{}throw Error(message);}
 if(!response.headers.get('content-type')?.toLowerCase().startsWith(type))throw Error('下载内容不是有效方案文件，请重新登录后重试');
 const bytes=new Uint8Array(await response.arrayBuffer()),declared=Number(response.headers.get('content-length'));if(bytes.length<4||bytes[0]!==80||bytes[1]!==75||bytes[2]!==3||bytes[3]!==4||declared>0&&declared!==bytes.length)throw Error('方案资料传输不完整，请重新下载');if(bytes.length>30*1024*1024)throw Error('方案资料超过下载大小限制');
 const objectUrl=urls.createObjectURL(new Blob([bytes],{type}));return{url:objectUrl,name:safeName,size:bytes.length,dispose:()=>urls.revokeObjectURL(objectUrl)};
}
export function startSchemeDownload(file,document=globalThis.document){const a=document.createElement('a');a.href=file.url;a.download=file.name;a.hidden=true;document.body.appendChild(a);try{a.click();}finally{a.remove();}}
