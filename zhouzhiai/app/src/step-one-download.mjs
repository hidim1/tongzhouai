const xlsxType='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

// Read the authenticated response before handing a file to the browser. A JSON
// login/error response must never be saved under an Excel filename.
export async function prepareStepOneDownload(url,name,size,{fetch:request=globalThis.fetch,URL:urls=globalThis.URL}={}){
 if(!/^\/api\/preview\/projects\/[^/?#]+\/step-one\/documents\/(?:step-upload|step-export)-[a-f0-9-]+\/(?:original|download)$/.test(url))throw Error('下载地址无效');
 const response=await request(url,{credentials:'same-origin',redirect:'error',cache:'no-store'});
 if(!response.ok){let message='文件下载失败，请重试';try{message=(await response.json()).error||message;}catch{}throw Error(message);}
 if(!response.headers.get('content-type')?.toLowerCase().startsWith(xlsxType))throw Error('返回内容不是 Excel 文件，请重新登录后重试');
 const bytes=new Uint8Array(await response.arrayBuffer()),expected=Number(size),declared=Number(response.headers.get('content-length'));
 if(bytes.length<4||bytes[0]!==80||bytes[1]!==75||bytes[2]!==3||bytes[3]!==4||expected>0&&bytes.length!==expected||declared>0&&bytes.length!==declared)throw Error('文件传输不完整，请重新下载');
 if(bytes.length>30*1024*1024)throw Error('文件超过下载大小限制');
 const safeName=String(name||'舟知表格.xlsx').replace(/[\\/:*?"<>|\x00-\x1f\x7f]/g,'_');
 const objectUrl=urls.createObjectURL(new Blob([bytes],{type:xlsxType}));
 return {url:objectUrl,name:safeName,size:bytes.length,dispose:()=>urls.revokeObjectURL(objectUrl)};
}

export function startStepOneDownload(file,document=globalThis.document){
 const anchor=document.createElement('a');anchor.href=file.url;anchor.download=file.name;
 anchor.hidden=true;document.body.appendChild(anchor);
 try{anchor.click();}finally{anchor.remove();}
}
