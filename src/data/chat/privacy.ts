// Every excerpt is plain text. Keep credentials, signed link parameters and file locations out of Agent requests and Chat history.
const secrets=/(?:\b(?:sk-|sk_live_|gh[pousr]_|github_pat_|AIza|xox[baprs]-)[a-z0-9_-]{10,})|(?:\b(?:bearer|password|passwd|token(?![ \t]+factory(?=$|[ \t\n，。；、,;!?！？]|\.(?:\s|$)))|secret|authorization|api[-_ ]?key)|密码|密钥|口令|验证码|令牌)(?:["' ]*\s*[:：=]\s*["']?|\s+(?!(?:是否|有没有|已经?|尚未)?(?:已|正确)?(?:配置|设置|启用|连接|保存|填写)(?:好|成功|了|过|吗|了吗)?[？?。！\s]*$)|(?:为|是(?!否)))[^"'\s，。；,}{]{3,}|-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/giu;
export function hasSecret(text:string){return text.search(secrets)>=0}
// Outbound excerpts drop query strings. In a returned Markdown link, public page
// selectors belong to the address, while signatures, credentials and tracking do not.
function publicUrl(raw:string,answer:boolean){
  const unmatched=Math.max(0,raw.split(')').length-raw.split('(').length);
  let trailing=0;
  while(trailing<unmatched&&raw[raw.length-trailing-1]===')')trailing++;
  const value=raw.slice(0,raw.length-trailing);
  const suffix=raw.slice(value.length);
  try{
    const u=new URL(value);
    const params=new URLSearchParams();
    if(answer)for(const [key,id] of u.searchParams){
      if(/^(?:id|sno|page|p|no|articleid|contentid|itemid|lang|locale)$/i.test(key)&&
        /^[\p{L}\d_-]{1,32}$/u.test(id)&&!hasSecret(id))params.append(key,id);
    }
    const query=params.toString();
    return u.origin+u.pathname+(query?'?'+query:'')+suffix;
  }catch{return '[链接]'+suffix}
}
export const clean=(text:string)=>sanitize(text,false);
export const cleanAnswer=(text:string)=>sanitize(text,true);
function sanitize(text:string,answer:boolean){
  return text.replace(secrets,'[已隐藏]')
    .replace(/HTML 选段批注（位置基于本版文档正文，偏移单位为 UTF-16）\s*\[\{.*$/gmu,'[选段批注]')
    // File destinations in Markdown can contain spaces, including the application support folder.
    .replace(/!?\[([^\]\n]*)\]\(\s*<(?:(?:file|data|blob|attachment):|\/(?:Users|home|private|var|tmp)\/|[A-Za-z]:\\)[^>\n]*>\s*\)/giu,'$1 [本机文件]')
    .replace(/(?:file:\/\/)?\/Users\/[^/\n]+\/Library\/Application Support\/[^\n，。；<>)]*/giu,'[本机文件]')
    .replace(/(?:file|data|blob|attachment):[^\s)\]}]+|(?:\/(?:Users|home|private|var|tmp)\/|[A-Za-z]:\\)[^\s，。；]+/giu,'[本机文件]')
    .replace(/https?:\/\/[^\s<>\]，。；、）】！？]+/giu,s=>publicUrl(s,answer)).replace(/\b[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\b/giu,'[记录编号]').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,'').trim();
}
export const clamp=(text:string,max:number)=>text.length<=max?text:text.slice(0,max-1)+'…';

export const localPrefix=/^(?:\/本机\s+|(?:请|这次|这轮|本次)?(?:仅限|仅|只)(?:用|使用|查|在)?本机(?:模式|记录|数据|处理|回答|查询)?[\s，,：:。]*)/u;
export function isLocalOnly(text:string){return localPrefix.test(text.trim())}

// A displayed title can combine a project, task and update. Check the
// original fields before shortening them or adding them to an Agent packet.
export function excludedFromContext(text?:string){
  return !!text&&(hasSecret(text)||text.split(/[\r\n]| · /u).some(isLocalOnly));
}

// Personal tasks can subsequently be delegated. Check every new project
// input before creating a project, and again at the transaction boundary.
export function checkWorkContent(fields:string[]){
  if(fields.some(hasSecret))throw Error('请移除可能包含的凭据后再安排工作。');
  if(fields.some(isLocalOnly))throw Error('仅本机内容不写入项目，请另行填写可以用于分工的要求。');
}
