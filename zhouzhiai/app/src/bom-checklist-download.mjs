// Download an authenticated text response as a local Blob, matching the Office
// download path. Never save an expired-login HTML/JSON response as a checklist.
export async function prepareBomChecklist(url,{fetch:request=globalThis.fetch,URL:urls=globalThis.URL}={}){
 if(!/^\/api\/preview\/projects\/[a-zA-Z0-9-]+\/bom-audits\/bom-audit-[a-f0-9-]+\/pending\.txt\?viewId=[a-zA-Z0-9-]+$/.test(url))throw Error('资料清单地址无效');
 const response=await request(url,{credentials:'same-origin',redirect:'error',cache:'no-store'});
 if(!response.ok){let message='资料清单下载失败，请重试';try{message=(await response.json()).error||message;}catch{}throw Error(message);}
 if(!response.headers.get('content-type')?.toLowerCase().startsWith('text/plain'))throw Error('返回内容不是资料清单，请重新登录后重试');
 const bytes=new Uint8Array(await response.arrayBuffer());if(!bytes.length||bytes.length>1024*1024)throw Error('资料清单传输不完整或超过大小限制');
 if(!new TextDecoder().decode(bytes).startsWith('部件待确认：已有依据、缺少资料与能力边界'))throw Error('资料清单内容不完整，请重新下载');
 const objectUrl=urls.createObjectURL(new Blob([bytes],{type:'text/plain;charset=utf-8'}));return{url:objectUrl,name:'部件待确认资料清单.txt',size:bytes.length,dispose:()=>urls.revokeObjectURL(objectUrl)};
}
