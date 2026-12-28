import {ObsidianLogo} from '../ui/ObsidianLogo';
import {LoadingState} from '../ui/LoadingState';
import {useEffect,useState} from 'react';
import {desktopHost,type VaultStatus} from '../../integration/desktop';
import {useWorkdeck} from '../../state/WorkdeckContext';
import {Icon} from '../ui/Icon';

export function MarkdownVaultSettings(){
  const host=desktopHost();
  const [status,setStatus]=useState<VaultStatus>();
  const [path,setPath]=useState('');
  const [query,setQuery]=useState('');
  const [auto,automatic]=useState(true);
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState('');
  const [retry,setRetry]=useState(0);
  const [error,setError]=useState('');
  useEffect(()=>{
    let active=true;
    setError('');
    void host?.markdownVault?.('status').then(s=>{if(active){setStatus(s);if(s.suggested)setPath(value=>value||s.suggested||'');}}).catch(()=>{if(active)setError('无法读取知识库设置。');});
    return ()=>{active=false;};
  },[host,retry]);
  useEffect(()=>{
    if(!status?.scanning || busy || !host?.markdownVault)return;
    let active=true;
    const timer=setTimeout(()=>void host.markdownVault!('status').then(value=>{
      if(active){setStatus(value);setError('');}
    }).catch(()=>{if(active)setError('无法读取索引进度，请稍后刷新。');}),1000);
    return ()=>{active=false;clearTimeout(timer);};
  },[status,busy,host]);
  async function change(action:'choose'|'refresh'|'disconnect'|'automatic'|'path'|'preview',value?:boolean|string|{path:string;automatic:boolean}){
    if(!host?.markdownVault||busy)return;
    setError('');setNotice('');setBusy(true);
    try{
      const next=await host.markdownVault(action,value);
      setStatus(next);
      if(action==='disconnect'){setQuery('');setPath('');automatic(status?.automatic ?? auto);setNotice('已断开，原文件保留在本机。');}
      if(!next.issue && !next.scanning && action==='refresh')setNotice('索引已刷新。');
      if(action==='automatic')setNotice(next.automatic?'已开启自动保存。':'已关闭自动保存。');
      if((action==='choose'||action==='path')&&!next.connected)setNotice('已取消连接。');
      if(next.connected && next.folder)setPath(next.folder);
      if(next.folder!==status?.folder)setQuery('');
    }
    catch{setError(action==='path'?'无法连接，请填写完整的知识库文件夹路径，并检查访问权限。':'没有完成操作，请检查文件夹权限后重试。');}
    finally{setBusy(false);}
  }
  const connected=status?.connected;
  const folder=status?.folder?.split(/[\\/]/).filter(Boolean).at(-1);
  const header=<div className="qd-vault-intro">
    <div className="qd-vault-stamp"><ObsidianLogo size={43}/></div>
    <div><strong>{connected && folder?folder:'Obsidian'}</strong>
      <p>{connected?'Obsidian · 本地 Markdown':'也可以连接普通的 Markdown 文件夹'}</p></div>
    <span className="qd-vault-state" data-active={!!connected && !status.issue}>{!host?.markdownVault?'桌面端可用':!status && error?'读取失败':status?.issue?'需要检查':connected?status.scanning?'索引中':'已连接':status?'未连接':'正在检查'}</span>
  </div>;
  if(!host?.markdownVault)return <div className="qd-vault-settings">{header}<p>请在桌面客户端连接本地知识库。</p></div>;
  return <div className="qd-vault-settings" aria-busy={busy}>
    {header}
    {busy && <p role="status">正在处理…</p>}
    {!busy && !status && !error && <LoadingState size="inline">正在检查本机连接</LoadingState>}
    {status && <>
    {!status?.connected && <form className="qd-vault-path" onSubmit={e=>{e.preventDefault();if(path.trim())void change('path',{path:path.trim(),automatic:auto});}}>
      <label htmlFor="vault-folder">{status?.suggested && path===status.suggested?'检测到已打开的 Obsidian 知识库':'知识库文件夹路径'}</label>
      <input id="vault-folder" aria-label="知识库路径" autoComplete="off" placeholder="粘贴 Obsidian 或 Markdown 文件夹的完整路径" spellCheck={false} value={path}
        disabled={busy} onChange={e=>setPath(e.target.value)}/>
      <button className="qd-btn primary" type="submit"  disabled={busy||!path.trim()}>连接知识库</button>
      <button type="button" disabled={busy} className="qd-vault-browse" onClick={()=>void change('choose',auto)}>
        <Icon name="folder" size={15}/>选择知识库文件夹</button>
    </form>}
    {status?.connected && <div className="qd-vault-info">
      <strong><Icon name="folder" size={17}/>{status.folder}</strong>
      <p role="status">{status.scanning?'正在读取 Markdown 笔记…':'已读取 '+(status.count??0)+' 篇笔记'}
        {status.updatedAt && !status.scanning?' · '+new Date(status.updatedAt).toLocaleTimeString()+' 更新':''}</p>
      {!!status.unavailable && <p>{status.unavailable} 篇笔记还未下载到本机。下载后点「刷新索引」即可补入。</p>}
      {status.partial && <p>部分内容未索引。最多读取 12,000 篇，每篇读取前 96 KB，合计约 2,400 万字。</p>}
    </div>}
    {status?.connected && <form className="qd-vault-path" onSubmit={e=>{e.preventDefault();if(query.trim()&&!status.scanning)void change('preview',query.trim());}}>
      <label htmlFor="vault-keyword">试搜本地笔记</label>
      <input id="vault-keyword" value={query} maxLength={160} onChange={e=>{setQuery(e.target.value);setStatus({...status,matches:undefined});}}
        placeholder="搜索标题或正文，摘录仅在本机显示" disabled={busy}/>
      <button className="qd-btn ghost" disabled={!query.trim() || busy || status.scanning}>查看摘录</button>
      {status.matches && <div className="qd-vault-matches" aria-live="polite">
        {status.matches.length===0 && <p>没有匹配的笔记。可以换个关键词，或刷新索引。</p>}
        {status.matches.map((row,index)=><details open={index===0} key={row.file}><summary>{row.file}</summary><p>{row.text}</p></details>)}
      </div>}
    </form>}
    <div className="qd-vault-flow">
      <div><span><Icon name="search" size={17}/></span><div>
        <strong>所有项目都可检索</strong>
        <p>派发任务时，所选 Agent 会收到相关摘录和文件名。请只连接愿意共享的资料。</p>
      </div></div>
      <label><span><Icon name="bookmark" size={17}/></span><div>
        <strong>自动保存任务成果和照片笔记</strong>
        <p>新任务成果写入 <b>QuanDeck / 任务成果</b>。新整理的照片原件、说明和回复写入 <b>QuanDeck / 照片笔记</b>。</p>
      </div>
    <input type="checkbox" role="switch" aria-label="自动保存所有项目的新任务成果" disabled={busy} checked={status?.connected?!!status.automatic:auto}
      onChange={e=>{if(status.connected)void change('automatic',e.target.checked);else {automatic(e.target.checked);setNotice('连接知识库后生效。');}}}/></label>
    </div>
    {connected && <div className="qd-vault-actions">
      <button type="button" disabled={busy} className="qd-btn ghost" onClick={()=>void change('refresh')}>刷新索引</button>
      <button type="button" disabled={busy} className="qd-btn ghost" onClick={()=>void change('choose',status.automatic)}>更换文件夹</button>
      <button type="button" disabled={busy} className="qd-vault-disconnect" onClick={()=>void change('disconnect')}>断开连接</button>
    </div>}
    <details className="qd-vault-help"><summary>哪些内容会被读取和保存？</summary>
      <p>原图和整理结果随笔记保存在本机。开启自动保存后，新增的照片整理和后续对话会在后台写入所选文件夹，文件为明文，可由该目录的同步服务同步。仅本机记录不写入此文件夹。</p>
      <p>索引保留在本机，跳过隐藏文件夹、符号链接和嵌套的 Git 仓库。台账、黑板和项目规则仍只在各自项目内共享。</p>
      <p>断开后停止检索和写入，保留已保存的文件和历史问答。</p>
    </details>
    </>}
    {notice && <p className="qd-setting-feedback" role="status">{notice}</p>}
    {(status?.issue||error) && <p role="alert">{error||status?.issue}
      {!status && <button type="button" className="qd-link" onClick={()=>setRetry(n=>n+1)}>重新读取</button>}
    </p>}
  </div>;
}

export function SaveTaskToLibrary({projectId,taskId,itemId}:{projectId:string;taskId:string;itemId?:string}){
  const host=desktopHost();
  const {toast}=useWorkdeck();
  const [active,setActive]=useState(false);
  const [busy,setBusy]=useState(false);
  useEffect(()=>{
    const update=()=>void host?.markdownVault?.('status').then(s=>setActive(s.connected)).catch(()=>setActive(false));
    update();window.addEventListener('focus',update);
    return ()=>window.removeEventListener('focus',update);
  },[host]);
  if(!active||!host?.saveMarkdownTask)return null;
  return <button type="button" aria-label="保存成果到知识库" title="保存成果到知识库" disabled={busy} onClick={async()=>{
    if(busy)return;
    setBusy(true);
    try{
      const count=await host.saveMarkdownTask!(projectId,taskId,itemId);
      toast(count.saved?'已将 '+count.saved+' 份成果写入知识库。':count.existing?'这批成果已在知识库里。':'任务还没有可保存的文字成果。');
    }catch{toast('没有写入知识库，请在设置里检查连接。','error');}
    finally{setBusy(false);}
  }}><ObsidianLogo size={15}/>存知识库</button>;
}
