export interface PreparedSchemeDownload {url:string;name:string;size:number;dispose:()=>void}
export function prepareSchemeDownload(url:string,name:string,options?:{fetch?:typeof fetch;URL?:typeof URL}):Promise<PreparedSchemeDownload>;
export function startSchemeDownload(file:PreparedSchemeDownload,document?:Document):void;
