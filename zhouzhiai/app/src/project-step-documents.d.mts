export function prepareProjectDocuments(api:(path:string,body?:unknown)=>Promise<any>,projectId:string,options?:{both?:boolean}):Promise<{proposal?:any;scale:any}>;
