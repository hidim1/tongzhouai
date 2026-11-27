// Product entitlements are evaluated from the authenticated account, never request headers/body.
export const membraneMembers = Object.freeze(['zhouzhi01','zhouzhi02','zhouzhi03','zhouzhi04','zhouzhi05','zhouzhi08','zhouzhi09','zhouzhi10','zhouzhics']);
const allowed = new Set(membraneMembers);
export const knowledgeMembers = Object.freeze(membraneMembers.filter(name=>!['zhouzhi09','zhouzhi10'].includes(name)));
const knowledgeAccounts = new Set(knowledgeMembers);
export function knowledgeAllowed(user) {
  if(user) return user.role === 'admin' || user.role === 'member' && knowledgeAccounts.has(user.username);
  return process.env.ZHOUZHI_MEMBER_MODE !== '1' || knowledgeAccounts.has(process.env.ZHOUZHI_MEMBER_USERNAME);
}
export function knowledgeRouteAllowed(req,user) {
  if(knowledgeAllowed(user)) return true;
  let p; try {p=decodeURIComponent(req.path);} catch {return false;}
  return !/^\/api\/knowledge(?:\/|$)/.test(p);
}
export function membraneAllowed(user) {
  if(user) return user.role === 'admin' || user.role === 'member' && allowed.has(user.username);
  return process.env.ZHOUZHI_MEMBER_MODE !== '1' || allowed.has(process.env.ZHOUZHI_MEMBER_USERNAME);
}
export function membraneRouteAllowed(req,user) {
  if(membraneAllowed(user)) return true;
  // Decode before classifying so encoded slashes/letters cannot bypass the gateway.
  let p; try {p=decodeURIComponent(req.path);} catch {return false;}
  return !/^\/api\/(?:projects(?:\/|$)|preview\/(?:projects|versions|images)(?:\/|$)|preview\/archive\/projects(?:\/|$))/.test(p);
}
export function memberWorkspacePayload(req,value) {
  if(req.path === '/api/bootstrap') {
    const membrane=membraneAllowed();
    return {...value,capabilities:{...value.capabilities,membrane,knowledge:knowledgeAllowed()},...(!membrane?{projects:[],jobs:[],sessions:[]}:{} )};
  }
  if(req.path === '/api/preview/state' && !membraneAllowed()) {
    return {...value,jobs:(value.jobs||[]).filter(j=>j.type==='general'&&j.sessionId),versions:[],images:[],templates:[],archived:(value.archived||[]).filter(x=>x.type==='sessions')};
  }
  return value;
}
// Shared URLs for jobs/downloads must be checked against their owning resource as well.
export function previewResourceAllowed(req,db) {
  if(membraneAllowed()) return true;
  let p; try {p=decodeURIComponent(req.path);} catch {return false;}
  const job=p.match(/^\/api\/preview\/jobs\/([^/]+)(?:\/|$)/);
  if(job) return db.jobs.some(j=>j.id===job[1]&&j.type==='general'&&j.sessionId);
  const output=p.match(/^\/api\/preview\/outputs\/([^/]+)(?:\/preview)?\/?$/);
  if(output) {
    // Deny ambiguity: a file referenced by a membrane version/job is still restricted.
    if(db.versions.some(v=>(v.outputs||[]).some(f=>f.id===output[1])) || db.jobs.some(j=>j.type!=='general'&&(j.files||[]).some(f=>f.id===output[1]))) return false;
    return db.jobs.some(j=>j.type==='general'&&j.sessionId&&(j.files||[]).some(f=>f.id===output[1]));
  }
  return membraneRouteAllowed(req);
}
