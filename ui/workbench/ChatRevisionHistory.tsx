import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Icon } from '../../src/components/ui/Icon';
import { markNoteSource } from '../../src/components/knowledge/noteSelectionRange';
import { noteChanges, type KnowledgeNote } from '../../src/data/knowledgeNotes';
import { ReadingUpdateMarks } from './ReadingUpdateMarks';
import { ReadingUpdateEntry } from './ReadingUpdateEntry';
import { projectRevisionRanges } from '../../src/data/projections/projectRevisionPositions';
import type { ReadingUpdate } from './readingUpdates';
import './note-reading.css';
import './chat-revision-history.css';

const surface={sheet:'.qpc-revision-sheet',editor:'.qpc-analysis-body',source:'.qpc-revision-source'};
type HistoryView={ids?:string[];line?:number;pin?:string};

export function ChatAnalysisDocument({note,children,onEdit}:{note:KnowledgeNote;children:ReactNode;onEdit:()=>void}) {
  const root=useRef<HTMLDivElement>(null),allButton=useRef<HTMLButtonElement>(null),from=useRef<HTMLElement | null>(null);
  const [view,setView]=useState<HistoryView>();
  const [mounted,setMounted]=useState(false);
  useLayoutEffect(()=>{setMounted(true);},[]);
  const updates=useMemo(()=>{
    const changes=noteChanges(note), positions=projectRevisionRanges(note,changes);
    return changes.map((change,index):ReadingUpdate=>({
      id:'change-'+index,at:change.at,label:change.field+' · '+(!change.before?'新增':!change.after?'删除':'修改'),
      before:change.before,text:change.after,ranges:positions.get(index),line:positions.get(index)?.[0]?.line,
    })).reverse();
  },[note]);
  const located=useMemo(()=>updates.filter(row=>row.ranges?.length),[updates]);
  function open(next:HistoryView,trigger:HTMLElement){from.current=trigger;setView(next);}
  function close(){
    setView(undefined);
    requestAnimationFrame(()=>{const el=from.current?.isConnected ? from.current : allButton.current;el?.focus({preventScroll:true});});
  }
  return <div className="qpc-revision-document" ref={root}>
    <div className="qpc-analysis-info"><details className="qpc-process-detail"><summary>已保存的项目分析<Icon name="chevron-right" size={12}/></summary>
      <p>{note.title} · 第 {note.revision} 版</p></details>
      <div className="qpc-analysis-tools">
        {!!updates.length && <button type="button" ref={allButton} onClick={e=>open({},e.currentTarget)} aria-label={'查看全部更新，共 '+updates.length+' 条'} title="查看全部更新"><Icon name="clock" size={15}/></button>}
        <button type="button" onClick={onEdit} aria-label="编辑原文" title="编辑原文"><Icon name="pencil" size={15}/></button>
      </div>
    </div>
    <div className="qpc-revision-sheet" key={note.revision}>
      <div className="qpc-analysis-body" data-qpc-passage>{note.body.trim() ? children : <p className="qpc-progress">正文已清空。</p>}</div>
      {!!located.length && <div hidden className="qpc-revision-source" aria-hidden="true"><ReactMarkdown
        skipHtml remarkPlugins={[remarkGfm]} rehypePlugins={[markNoteSource]} components={{img:({alt})=><span>{alt || '图片'}</span>}}>{note.body}</ReactMarkdown></div>}
    </div>
    {mounted && !!located.length && <ReadingUpdateMarks host={root} surface={surface} body={note.body} updates={located} openKey={view?.pin}
      open={(pin,trigger)=>open({ids:pin.ids,line:pin.line,pin:pin.key},trigger)}/>}
    {view && <HistoryDrawer view={view} updates={updates} onAll={()=>setView({})} onClose={close}/>}
  </div>;
}

function HistoryDrawer({view,updates,onAll,onClose}:{view:HistoryView;updates:ReadingUpdate[];onAll:()=>void;onClose:()=>void}) {
  const box=useRef<HTMLDialogElement>(null);
  useLayoutEffect(()=>{const dialog=box.current;dialog?.showModal();return()=>{dialog?.close();};},[]);
  useEffect(()=>{box.current?.querySelector('.qpc-history-list')?.scrollTo(0,0);},[view.ids]);
  const displayed=view.ids?updates.filter(u=>view.ids!.includes(u.id)):updates;
  return createPortal(<dialog ref={box} className="qpc-history-drawer" aria-label="分析更新记录"
    onCancel={e=>{e.preventDefault();onClose();}} onClick={e=>{const rect=e.currentTarget.getBoundingClientRect();
      if(e.target===e.currentTarget && (e.clientX<rect.left || e.clientX>=rect.right || e.clientY<rect.top || e.clientY>=rect.bottom))onClose();}}>
    <header><button data-qd-dismiss type="button" aria-label="关闭更新记录" title="关闭" onClick={onClose} autoFocus><Icon name="close" size={17}/></button><h2>更新记录</h2></header>
    {view.line!==undefined && <div className="qr-update-scope"><strong>第 {view.line+1} 行</strong><button type="button" onClick={onAll}>全部更新</button></div>}
    <div className="qpc-history-list"><ol className="qr-reading-updates">{displayed.map(u=><ReadingUpdateEntry key={u.id} update={u}/>)}</ol></div>
  </dialog>,document.body);
}
