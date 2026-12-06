import { useEffect, useRef, useState } from 'react';
import type { CanvasView } from './InspirationStage';
import type { InspirationBoard } from '../../data/inspirationCanvas';
import { Icon } from '../ui/Icon';

export function InlineCardTitle({title,rename}:{title:string;rename:(original:string,next:string)=>Promise<boolean>}) {
  const [editing,setEditing] = useState(false);
  const [draft,setDraft] = useState('');
  const [failed,setFailed] = useState(false);
  const [busy,setBusy] = useState(false);
  const initial = useRef(title);
  const inFlight = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const restore = () => requestAnimationFrame(()=>button.current?.focus({preventScroll:true}));
  function close(returnFocus:boolean) {
    setEditing(false);
    setFailed(false);
    if(returnFocus)restore();
  }
  async function commit(returnFocus:boolean) {
    if(inFlight.current)return;
    if(!draft.trim() || initial.current===draft.trim()) { close(returnFocus); return; }
    inFlight.current=true;
    setBusy(true);
    try {
      if(await rename(initial.current,draft.trim())) close(returnFocus);
      else setFailed(true);
    } finally {inFlight.current=false;setBusy(false);}
  }
  useEffect(()=>{if(editing){input.current?.focus();input.current?.select();}},[editing]);
  if (!editing) return <button type="button" ref={button} data-card-action className="qd-flow-node-title" title={'点击重命名「'+title+'」'}
    aria-label={'重命名「'+title+'」'} onClick={()=>{initial.current=title;setDraft(title);setEditing(true);}}>{title}</button>;
  return <div data-card-action data-canvas-unsaved="true" className="qd-node-rename" onBlur={event=>{
    if (!event.currentTarget.contains(event.relatedTarget) && !failed) void commit(false);
  }}>
    <input ref={input} aria-label="卡片名称" maxLength={240} readOnly={busy} value={draft} onChange={e=>{setDraft(e.target.value);setFailed(false);}}
      onKeyDown={e=>{
        if(e.nativeEvent.isComposing || busy)return;
        if(e.key==='Escape') {e.preventDefault();e.stopPropagation();close(true);}
        if(e.key==='Enter'){e.preventDefault();void commit(true);}
      }}/>
    {failed && <button type="button" onClick={()=>void commit(true)}>重试</button>}
  </div>;
}

export function CanvasCardSearch({notes,board,pick,close}:{notes:Map<string,CanvasView>;board:InspirationBoard;pick:(id:string)=>void;close:()=>void}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [query,setQuery] = useState('');
  useEffect(()=>{dialog.current?.showModal();},[]);
  const term=query.trim().normalize('NFKC').toLocaleLowerCase();
  const cards=board.nodes.filter(node => {
    const view=notes.get(node.noteId);
    return [view?.title,node.idea?.detail,node.configuration?.requirements,node.resultCard?.expectation]
      .some(value=>value?.normalize('NFKC').toLocaleLowerCase().includes(term));
  });
  return <dialog className="qd-method-dialog qd-search-cards" aria-label="查找卡片" ref={dialog}
    onCancel={e=>{e.preventDefault();close();}} onKeyDown={e=>{if(e.key==='Escape')e.stopPropagation();}}>
    <header><h3>查找卡片</h3><button data-qd-dismiss aria-label="关闭窗口" onClick={close}><Icon name="close" size={17}/></button></header>
    <input type="search" autoFocus aria-label="搜索画布卡片" placeholder="搜索名称或说明" value={query} onChange={e=>setQuery(e.target.value)}/>
    <div className="qd-lookup-rows">{cards.map(node=><button type="button" key={node.noteId} onClick={()=>pick(node.noteId)}>
      <span>{notes.get(node.noteId)?.title}</span><Icon name="arrow-right" size={14}/></button>)}
      {!cards.length && <p>没有匹配的卡片。</p>}</div>
  </dialog>;
}
