import {randomUUID} from 'node:crypto';
import {lstat,readFile,writeFile,rename,unlink,mkdir,chmod} from 'node:fs/promises';
import {homedir} from 'node:os';
import {dirname,isAbsolute,join,parse,resolve} from 'node:path';

const start='<!-- BEGIN QuanDeck Ego Lite -->';
const end='<!-- END QuanDeck Ego Lite -->';
const rules=[
  '## 浏览器统一使用 Ego Lite','',
  '- 网页浏览、检索、交互和页面核验均使用 Ego Lite。开始前运行 '+code('ego-browser skill')+' 并按当前版本指南操作。找不到命令、需要登录或无法保证隔离时说明原因，不自行改用其他浏览器。',
  '- 用户明确要求的日常浏览或已登录网页操作可在 Ego Lite 的专用任务空间处理。不要导入个人资料，不读取、复制或修改凭据，不替用户确认系统权限。结束时按指南关闭本任务创建的页面。',
  '- 自动化测试、页面验收、截图、打印 PDF 和网页渲染只能使用一次性的隔离 Ego Lite 实例和测试数据。每次使用新的临时用户目录、独立服务名、'+code('--use-mock-keychain')+' 与 '+code('--password-store=basic')+'，结束时关闭并清理。禁止读取或复用个人配置、真实 Cookie、钥匙串、登录凭据和已有调试端口。不要点「始终允许」或替测试修改系统权限。',
];
function code(value){return String.fromCharCode(96)+value+String.fromCharCode(96)}

// The renderer supplies an agent/connection ID, never a file path. Only a
// live main-process connection may supply a workspace for project rules.
export function browserRuleTarget({tool,projectPath},{home=homedir(),env=process.env}={}){
  const folder=(key,base)=>env[key]||join(home,base);
  let directory,file='AGENTS.md',scope='';
  switch(tool){
    case 'codex':directory=folder('CODEX_HOME','.codex');break;
    case 'claude':directory=folder('CLAUDE_CONFIG_DIR','.claude');file='CLAUDE.md';break;
    case 'hermes':directory=folder('HERMES_HOME','.hermes');break;
    case 'antigravity':directory=join(home,'.gemini');file='GEMINI.md';break;
    case 'workbuddy':case 'dsh':directory=projectPath;scope=tool;break;
    default:throw Error('未识别的 Agent。');
  }
  if(!directory||!isAbsolute(directory)||resolve(directory)===parse(directory).root||scope&&resolve(directory)===resolve(home))
    throw Error('请选择此 Agent 的工作目录。');
  return {path:join(directory,file),file,scope};
}

function delimiters(scope){
  const mark=line=>scope?line.replace('Lite -->','Lite '+scope+' -->'):line;
  return [mark(start),mark(end)];
}
export function mergeBrowserRule(text,enabled,scope=''){
  const [begin,finish]=delimiters(scope);
  const nl=text.includes('\r\n')?'\r\n':'\n';
  const block=[begin,...scope?['仅适用于 '+(scope==='workbuddy'?'WorkBuddy':'DSH')+' 在这个工作目录中的任务。','']:[],...rules,finish].join(nl);
  const left=text.indexOf(begin),right=text.indexOf(finish);
  if(left===-1&&right===-1){
    if(!enabled)return text;
    const separator=!text||text.endsWith('\n\n')||text.endsWith('\r\n\r\n')?'':text.endsWith('\n')?nl:nl+nl;
    return text+separator+block+nl;
  }
  if(left<0||right<left||text.lastIndexOf(begin)!==left||text.lastIndexOf(finish)!==right||
      left>0&&!/[\n\uFEFF]/.test(text[left-1])||!/^(?:\r?\n|$)/.test(text.slice(right+finish.length)))
    throw Error('Ego Lite 配置标记不完整，请检查规则文件。');
  const after=text.slice(right+finish.length);
  return text.slice(0,left)+(enabled?block+after:after.replace(/^\r?\n/,''));
}

async function existing(path){
  const stat=await lstat(path).catch(e=>{if(e.code!=='ENOENT')throw e});
  if(!stat)return {text:''};
  if(!stat.isFile()||stat.nlink!==1||stat.size>1024*1024)throw Error('请检查规则文件类型和大小。');
  const bytes=await readFile(path);
  const text=bytes.toString('utf8');
  if(text.includes('\0')||!Buffer.from(text).equals(bytes))throw Error('规则文件须为 UTF-8 文本。');
  return {text,stat};
}

const writing=new Set();
export async function configureBrowserRule(connection,enabled=true,options){
  const {path,scope,file}=browserRuleTarget(connection,options),dir=dirname(path);
  if(writing.has(path))throw Error('此规则正在更新。');
  writing.add(path);
  const tmp=join(dir,'.qd-rules-'+randomUUID()+'.tmp');
  let created=false;
  try{
    if(enabled&&!scope)await mkdir(dir,{recursive:true,mode:0o700});
    const folder=await lstat(dir).catch(e=>{if(enabled||e.code!=='ENOENT')throw e});
    if(!folder&&!enabled)return file;
    if(!folder?.isDirectory())throw Error('请选择实际的配置目录。');
    const before=await existing(path);
    const updated=mergeBrowserRule(before.text,enabled,scope);
    if(before.text===updated)return file;
    await writeFile(tmp,updated,{mode:0o600,flag:'wx'});created=true;
    if(before.stat)await chmod(tmp,before.stat.mode&0o777);
    const latest=await existing(path);
    if(before.text!==latest.text||before.stat?.ino!==latest.stat?.ino||before.stat?.ctimeMs!==latest.stat?.ctimeMs||
      (await lstat(dir)).ino!==folder.ino||options?.current&&!options.current())throw Error('配置或连接已变更。');
    await rename(tmp,path);created=false;
    if((await existing(path)).text!==updated)throw Error('无法核对规则文件。');
    return file;
  }finally{
    if(created)await unlink(tmp).catch(()=>{});
    writing.delete(path);
  }
}
