// Every excerpt is plain text. Keep credentials, signed link parameters and file locations out of Agent requests and Chat history.
const secrets=/(?:\b(?:sk-|sk_live_|gh[pousr]_|github_pat_|AIza|xox[baprs]-)[a-z0-9_-]{10,})|(?:\b(?:bearer|password|passwd|token|secret|authorization|api[-_ ]?key)|密码|密钥|口令|验证码|令牌)(?:["' ]*\s*[:：=]\s*["']?|\s+(?!(?:是否|有没有|已经?|尚未)?(?:已|正确)?(?:配置|设置|启用|连接|保存|填写)(?:好|成功|了|过|吗|了吗)?[？?。！\s]*$)|(?:为|是(?!否)))[^"'\s，。；,}{]{3,}|-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/giu;
export function hasSecret(text:string){return text.search(secrets)>=0}
export function clean(text:string){
  return text.replace(secrets,'[已隐藏]')
    .replace(/HTML 选段批注（位置基于本版文档正文，偏移单位为 UTF-16）\s*\[\{.*$/gmu,'[选段批注]')
    // File destinations in Markdown can contain spaces, including the application support folder.
    .replace(/!?\[([^\]\n]*)\]\(\s*<(?:(?:file|data|blob|attachment):|\/(?:Users|home|private|var|tmp)\/|[A-Za-z]:\\)[^>\n]*>\s*\)/giu,'$1 [本机文件]')
    .replace(/(?:file:\/\/)?\/Users\/[^/\n]+\/Library\/Application Support\/[^\n，。；<>)]*/giu,'[本机文件]')
    .replace(/(?:file|data|blob|attachment):[^\s)\]}]+|(?:\/(?:Users|home|private|var|tmp)\/|[A-Za-z]:\\)[^\s，。；]+/giu,'[本机文件]')
    .replace(/https?:\/\/[^\s<>，。；]+/giu,s=>{
      try{const u=new URL(s);return u.origin+u.pathname}catch{return '[链接]'}
    }).replace(/\b[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\b/giu,'[记录编号]').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,'').trim();
}
export const clamp=(text:string,max:number)=>text.length<=max?text:text.slice(0,max-1)+'…';
