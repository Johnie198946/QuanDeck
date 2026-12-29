import {useContext,useEffect,useRef,useState} from 'react';
import {Icon} from '../../src/components/ui/Icon';
import {desktopHost} from '../../src/integration/desktop';
import {clean} from '../../src/data/chat/privacy';
import type {ProjectReference} from '../../src/data/projectChatRecords';
import {DiscussionContext,sourceFiles,taskFor,type SourceData} from './projectDiscussion';

export function ReadProjectFile({data}:{data:SourceData}){
  const chat=useContext(DiscussionContext)!;
  const [working,read]=useState('');
  const [error,fail]=useState('');
  const host=desktopHost();
  const files=sourceFiles(data,chat.target);
  const alive=useRef(true);
  useEffect(()=>{alive.current=true;return ()=>{alive.current=false}},[]);
  if(!files.length||chat.target.passage)return null;
  async function selectFile(entry:typeof files[number]){
    if(!host?.readWorkspaceFile||working)return;
    read(entry.file.id);fail('');
    try{
      const result=await host.readWorkspaceFile({projectId:data.snapshot.project.id,fileId:entry.file.id,term:''});
      if(!alive.current)return;
      const text=clean(result.text||'').trim();
      if(!text)throw Error('这份附件没有可读取的文字。请打开原件核对，或选取其他资料。');
      const passage:ProjectReference={kind:'attachment',key:entry.key,title:entry.file.name+(result.method?' · '+result.method:''),
        excerpt:text.slice(0,2400),offset:0,clipped:result.partial||text.length>2400};
      chat.select({...chat.target,turnId:undefined,origin:undefined,passage});
    }catch(e){if(alive.current)fail(e instanceof Error?e.message:'未能读取附件，请核对原件。')}
    finally{if(alive.current)read('')}
  }
  return <div className="qdt-file-source">
    {host?.readWorkspaceFile?<details><summary>从原件提取文字 · {files.length}</summary>
      <p>只读取选中的附件。先核对文字，再随问题发出。</p>
      {files.map(entry=><button type="button" key={entry.key} disabled={!!working} onClick={()=>void selectFile(entry)}>
        <Icon name="document" size={14}/>{working===entry.file.id?'正在读取…':entry.file.name}
      </button>)}
    </details>:<p>当前仅有附件名称，请打开原件核对内容。</p>}
    {error&&<p role="alert">{error}</p>}
  </div>;
}

export function ReferencePicker(){
  const chat=useContext(DiscussionContext)!;
  const [open,show]=useState(false);
  const [query,search]=useState('');
  const rows=chat.resources.filter(r=>r.key!==chat.target.resourceKey);
  if(!rows.length)return null;
  const compare=chat.target.compareKey;
  if(compare)return <button type="button" onClick={()=>chat.select({resourceKey:chat.target.resourceKey})}>结束比较</button>;
  return <div className="qdt-pick" onKeyDown={e=>{if(e.key==='Escape')show(false)}}>
    <button type="button" aria-expanded={open} onClick={()=>show(!open)}><Icon name="plus" size={15}/>加入比较</button>
    {open&&<div><input type="search" aria-label="筛选比较资料" autoFocus value={query} placeholder="搜索项目里的另一份资料" onChange={e=>search(e.target.value)}/>
      <ul>{rows.filter(r=>r.search.includes(query.trim().toLowerCase())).slice(0,60).map(row=><li key={row.key}>
        <button type="button" onClick={()=>{show(false);chat.select({resourceKey:chat.target.resourceKey,compareKey:row.key})}}>
          <Icon name="document" size={15}/>{row.title}
        </button>
      </li>)}</ul></div>}
  </div>;
}

export function SourcePassage({reference,before,after,scope}:{reference:ProjectReference;before:string;after:string;scope:Parameters<typeof taskFor>[1]}){
  const chat=useContext(DiscussionContext)!;
  const mark=useRef<HTMLElement>(null);
  const [selection,pick]=useState<ProjectReference>();
  useEffect(()=>{
    pick(undefined);
    const select=()=>{
      const root=mark.current;
      const s=window.getSelection();
      if(!root||!s?.rangeCount||s.isCollapsed||!root.contains(s.anchorNode)||!root.contains(s.focusNode))return;
      const range=s.getRangeAt(0);
      const text=range.toString();
      if(!text.trim()||text.length>2400)return;
      const lead=range.cloneRange();
      lead.selectNodeContents(root);lead.setEnd(range.startContainer,range.startOffset);
      pick({...reference,offset:reference.offset+lead.toString().length,excerpt:text,clipped:true});
    };
    document.addEventListener('selectionchange',select);
    return ()=>document.removeEventListener('selectionchange',select);
  },[reference.key,reference.offset,reference.excerpt]);
  return <>
    <blockquote>{before}<mark ref={mark}>{reference.excerpt}</mark>{after}</blockquote>
    <button type="button" className="qdt-ask-passage" onClick={()=>chat.select({scope,resourceKey:reference.kind==='resource'?reference.key:scope?undefined:chat.target.resourceKey,
      passage:selection??reference})}><Icon name="message" size={14}/>{selection?'问选中文字':'问这段'}</button>
  </>;
}
