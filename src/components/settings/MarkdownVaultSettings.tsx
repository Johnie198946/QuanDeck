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
  const [error,setError]=useState('');
  useEffect(()=>{
    let active=true;
    void host?.markdownVault?.('status').then(s=>{if(active){setStatus(s);if(s.suggested)setPath(value=>value||s.suggested||'');}}).catch(()=>{if(active)setError('无法读取知识库设置。');});
    return ()=>{active=false;};
  },[host]);
  useEffect(()=>{
    if(!status?.scanning)return;
    const timer=setInterval(()=>void host?.markdownVault?.('status').then(setStatus).catch(()=>{}),1000);
    return ()=>clearInterval(timer);
  },[status?.scanning,host]);
  async function change(action:'choose'|'refresh'|'disconnect'|'automatic'|'path'|'preview',value?:boolean|string|{path:string;automatic:boolean}){
    if(!host?.markdownVault||busy)return;
    setError('');setBusy(true);
    try{
      const next=await host.markdownVault(action,value);
      setStatus(next);
      if(action==='disconnect'){setQuery('');setPath('');}
      if(next.connected && next.folder)setPath(next.folder);
    }
    catch{setError(action==='path'?'无法连接，请填写完整的知识库文件夹路径，并检查访问权限。':'没有完成操作，请检查文件夹权限后重试。');}
    finally{setBusy(false);}
  }
  if(!host?.markdownVault)return <p>请在桌面客户端连接本地知识库。</p>;
  return <div className="qd-vault-settings" aria-busy={busy}>
    <div className="qd-setting-row"><div>
      <strong>Obsidian 或 Markdown 文件夹</strong>
      <p>所有项目共用。提问或交办任务时，Agent 会收到与问题相关的笔记摘录和文件名，也能继续参考项目台账和黑板。</p>
      <p>请只选择愿意分享给所用 Agent 的资料。会跳过隐藏文件夹、符号链接和嵌套的 Git 仓库。</p>
    </div></div>
    {!status?.connected && <form className="qd-vault-path" onSubmit={e=>{e.preventDefault();if(path.trim())void change('path',{path:path.trim(),automatic:auto});}}>
      <label htmlFor="vault-folder">{status?.suggested && path===status.suggested?'检测到已打开的 Obsidian 知识库':'知识库文件夹路径'}</label>
      <input id="vault-folder" aria-label="知识库路径" autoComplete="off" placeholder="粘贴 Obsidian 或 Markdown 文件夹的完整路径" spellCheck={false} value={path}
        disabled={busy} onChange={e=>setPath(e.target.value)}/>
      <button type="submit" className="qd-btn primary" disabled={busy||!path.trim()}>{busy?'连接中…':'连接知识库'}</button>
    </form>}
    {status?.connected && <div className="qd-vault-info">
      <strong><Icon name="folder" size={17}/>{status.folder}</strong>
      <p role="status">{status.scanning?'正在读取 Markdown 笔记…':'已读取 '+status.count+' 篇笔记'}
        {status.updatedAt && !status.scanning?' · '+new Date(status.updatedAt).toLocaleTimeString()+' 更新':''}</p>
      {!!status.unavailable && <p>{status.unavailable} 篇笔记还未下载到本机。下载后点「刷新索引」即可补入。</p>}
      {status.partial && <p>部分内容未索引。最多读取 12,000 篇，每篇读取前 96 KB，合计约 2,400 万字。</p>}
    </div>}
    {status?.connected && <form className="qd-vault-path" onSubmit={e=>{e.preventDefault();if(query.trim())void change('preview',query.trim());}}>
      <label htmlFor="vault-keyword">试搜本地笔记</label>
      <input id="vault-keyword" value={query} maxLength={160} onChange={e=>{setQuery(e.target.value);setStatus({...status,matches:undefined});}}
        placeholder="输入主题，在本机查看 Agent 能参考的内容" disabled={busy}/>
      <button className="qd-btn ghost" disabled={!query.trim() || busy || status.scanning}>查看摘录</button>
      {status.matches && <div className="qd-vault-matches" aria-live="polite">
        {status.matches.length===0 && <p>没有匹配的笔记。可以换个关键词，或刷新索引。</p>}
        {status.matches.map(row=><details key={row.file}><summary>{row.file}</summary><p>{row.text}</p></details>)}
      </div>}
    </form>}
    <label className="qd-setting-row"><div>
      <strong>自动保存所有项目的新任务成果</strong>
      <p>连接后，新回复和已提交的文字成果会写入「QuanDeck / 任务成果」。历史成果可在任务详情里单独保存。</p>
    </div>
    <input type="checkbox" role="switch" aria-label="自动保存所有项目的新任务成果" disabled={busy} checked={status?.connected?!!status.automatic:auto}
      onChange={e=>status?.connected?void change('automatic',e.target.checked):automatic(e.target.checked)}/></label>
    <div className="qd-vault-actions">
      <button type="button" disabled={busy} className="qd-btn ghost" onClick={()=>void change('choose',status?.connected?status.automatic:auto)}>
        <Icon name="folder" size={15}/>{status?.connected?'更换文件夹':'选择知识库文件夹'}</button>
      {status?.connected && <>
        <button type="button" disabled={busy} className="qd-btn ghost" onClick={()=>void change('refresh')}>刷新索引</button>
        <button type="button" disabled={busy} className="qd-btn ghost" onClick={()=>void change('disconnect')}>断开连接</button>
      </>}
    </div>
    {status?.connected && <p>断开后停止引用和写入，已保存的文件和历史问答会保留。</p>}
    {(status?.issue||error) && <p role="alert">{error||status?.issue}</p>}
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
  }}><Icon name="bookmark" size={14}/>存知识库</button>;
}
