/** A browser workbench may have its own API. Keep credentials out of URLs
 * and only permit cleartext transport for a loopback developer service. */
export function serviceUrl(value:string) {
  const base = value.startsWith('/') && !value.startsWith('//') && typeof location!=='undefined'
    ? new URL(value,location.origin) : new URL(value);
  const local=['localhost','127.0.0.1','[::1]'].includes(base.hostname);
  if(base.username || base.password || base.search || base.hash ||
     !(base.protocol==='https:' || (local && base.protocol==='http:')))throw Error('在线服务必须使用 HTTPS，地址中不能包含凭据或参数。');
  return base.href.replace(/\/$/,'');
}
