export const uploadAccept:string;
export const uploadMaxBytes:number;
export function uploadNameAllowed(name:string):boolean;
export function validateUploads(files:ReadonlyArray<{name:string;size:number}>):void;
