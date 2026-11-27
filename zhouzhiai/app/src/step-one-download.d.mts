export interface PreparedStepOneDownload {url:string;name:string;size:number;dispose:()=>void}
export function prepareStepOneDownload(url:string,name:string,size?:number,options?:{fetch?:typeof fetch;URL?:typeof URL}):Promise<PreparedStepOneDownload>;
export function startStepOneDownload(file:PreparedStepOneDownload,document?:Document):void;
