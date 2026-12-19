export function publicImageLink(raw?:string) {
  if (typeof raw!=='string'||!raw || raw.length>2048) return;
  try {
    const url=new URL(raw);
    if (url.protocol!=='https:' || url.username || url.password || url.port ||
        !url.hostname.includes('.') || /(?:^|\.)(?:local|localhost|internal|lan|localdomain|home|corp|intranet|\d+)\.?$/i.test(url.hostname) ||
        [...url.searchParams.keys()].some(key=>/^(?:key|api_key|api-key|apikey|token|secret|password|session|auth|access_token|signature|x-amz-.+|x-goog-.+)$/i.test(key))) return;
    return url.href;
  } catch { return; }
}
