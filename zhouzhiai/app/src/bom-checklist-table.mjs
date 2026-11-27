// Preserve the cost sheet's section and row order, including additions to an existing section.
export function checklistSections(rows){const groups=new Map();for(const row of rows){const key=row.section||'部件清单';if(!groups.has(key))groups.set(key,[]);groups.get(key).push(row);}return [...groups].map(([name,rows])=>({name,rows}));}
