export interface PreparedBomChecklist {url:string;name:string;size:number;dispose:()=>void}
export function prepareBomChecklist(url:string,options?:{fetch?:typeof fetch;URL?:typeof URL}):Promise<PreparedBomChecklist>;
