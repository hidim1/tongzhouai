export const sharedFeedCipKeys:string[];
export const engineeringFields:Array<{key:string,label:string,unit:string,type:string,group:string,signed?:boolean}>;
export function normalizeEngineeringInputs(value?:Record<string,string>):Record<string,string>;
