// Only explicitly configured entry points may share the same deployment.
export function deploymentOrigins(primary, additional = '') {
  if (!primary) {
    if (additional) throw Error('本机模式不允许额外入口');
    return [];
  }
  const base = new URL(primary);
  const values = [primary, ...String(additional).split(',').map(v=>v.trim()).filter(Boolean)];
  return [...new Set(values)].map(value=>{
    const url=new URL(value);
    if(url.origin!==value||url.protocol!==base.protocol||url.port!==base.port||url.username||url.password)
      throw Error('额外入口必须使用相同协议和端口，并提供完整来源地址');
    return url;
  });
}
export function deploymentRequestOrigin(req, urls) {
  return urls.find(url=>url.host===req.get('host'))?.origin;
}
