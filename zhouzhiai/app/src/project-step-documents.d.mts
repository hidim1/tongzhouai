export function selectedDocumentNode(nodes:Array<{id:string;type?:string}>,choice?:string|null,saved?:string|null):string|null;
export function prepareProjectDocuments(api:(path:string,body?:unknown)=>Promise<any>,projectId:string,options?:{both?:boolean;nodeId?:string|null}):Promise<{proposal?:any;scale:any}>;
export function projectEvidenceOutdated(options:{sources:any;nodeId?:string|null;currentNodeId?:string|null;linked?:boolean;projectFiles:any;editing?:boolean;sourceRevision?:number|null}):boolean;
