// The two editors for one process module must share one canonical value object.
// Legacy standalone panels retain their snapshot behaviour.
export function bindReviewValues(saved,{shared=false}={}){
 const existing=saved&&saved.values&&typeof saved.values==='object'&&!Array.isArray(saved.values)?saved.values:{};
 const values=shared?existing:Object.fromEntries(Object.entries(existing).filter(([,v])=>typeof v==='string'));
 return {values,snapshot:()=>shared?values:{...values}};
}
