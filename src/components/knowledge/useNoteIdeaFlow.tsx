import {useEffect, useRef, useState, type RefObject} from 'react';
import {connectIdea, emptyIdeaFlow, ideaInputs, type IdeaConnection, type IdeaInput, type IdeaPorts as PortSelection, type NoteIdeaFlow} from '../../data/noteIdeaFlow';
import {mutateKnowledge} from '../../data/knowledgeStore';
import {newIdeaCard, noteIdeaCards} from '../../../ui/workbench/NoteBlocks';
import {IdeaPorts} from './NoteIdeaConnections';
import {NoteCommentKindBadge} from './NoteCommentKind';

type Dialog = {cardId:string; text:string; id?:string; commentId?:string};

export function useNoteIdeaFlow({noteId, body, flow, host, saveDraft, replaceBody}:{
  noteId:string; body:string; flow:NoteIdeaFlow | undefined; host:RefObject<HTMLElement|null>;
  saveDraft:()=>Promise<unknown>; replaceBody:(body:string)=>void;
}) {
  const [dialog,setDialog]=useState<Dialog>();
  const [keyboardSource,setKeyboardSource]=useState<string>();
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const ref=useRef<HTMLDialogElement>(null);
  const latestBody=useRef(body);
  latestBody.current=body;
  const cards=noteIdeaCards(body);
  const ids=new Set(cards.keys());
  const current=flow ?? emptyIdeaFlow();
  const connections=current.connections.filter(edge=>ids.has(edge.from) && ids.has(edge.to));

  useEffect(()=>{
    if(!dialog || !ref.current || ref.current.open)return;
    const previous=document.activeElement;
    ref.current.showModal();
    return ()=>{if(previous instanceof HTMLElement && previous.isConnected)previous.focus();};
  },[!!dialog]);

  async function save(update:(draft:NoteIdeaFlow, storedBody:string)=>void) {
    if(!await saveDraft()) throw Error('笔记已关闭。');
    await mutateKnowledge(library=>{
      const note=library.notes.find(item=>item.id===noteId && !item.archivedAt);
      if(!note)throw Error('笔记已关闭。');
      update(note.ideaFlow ??= emptyIdeaFlow(),note.body);
    },noteId);
  }

  async function perform(update:()=>Promise<void>) {
    if(busy)return;
    setBusy(true);setError('');
    try {await update();setDialog(undefined);}
    catch(cause) {setError(cause instanceof Error?cause.message:'保存思路失败，请重试。');}
    finally {setBusy(false);}
  }

  function connect(from:string,to:string,ports?:PortSelection) {
    const outputs=current.outputs[from] ?? [];
    void perform(()=>addConnection(from,to,outputs.length===1?outputs[0].id:undefined,ports));
  }

  function makeTask(from:string,output:string) {
    const id=crypto.randomUUID();
    void perform(async()=>{
      replaceBody(latestBody.current.trimEnd()+newIdeaCard(id,true));
      await addConnection(from,id,output);
      requestAnimationFrame(()=>focusCard(id));
    });
  }

  function addConnection(from:string,to:string, outputId?:string, ports?:PortSelection) {
    return save((draft,storedBody)=>{
      const live=noteIdeaCards(storedBody);
      if(!live.has(from) || !live.has(to))throw Error('卡片已移动或删除，请重新选择。');
      draft.connections=draft.connections.filter(edge=>live.has(edge.from) && live.has(edge.to));
      const output=draft.outputs[from]?.find(item=>item.id===outputId);
      if(outputId && !output)throw Error('这条结论已变化，请重新选择。');
      connectIdea(draft,from,to,output,ports);
    });
  }

  function changeInput(edge:IdeaConnection, outputId:string) {
    return perform(()=>save(draft=>{
      const saved=draft.connections.find(item=>item.from===edge.from && item.to===edge.to && item.input?.id===edge.input?.id);
      const output=draft.outputs[edge.from]?.find(item=>item.id===outputId);
      if(!saved || !output)throw Error('连线或结论已变化。');
      if(draft.connections.some(item=>item!==saved && item.from===edge.from && item.to===edge.to && item.input?.id===output.id)){
        draft.connections=draft.connections.filter(item=>item!==saved);
      } else {
        saved.input={...output,from:edge.from};
      }
    }));
  }

  const focusCard=(id:string)=>{
    const card=Array.from(host.current?.querySelectorAll<HTMLElement>('[data-idea-card]') ?? []).find(item=>item.dataset.ideaCard===id);
    card?.scrollIntoView({block:'center',behavior:'smooth'});
    card?.querySelector('textarea')?.focus({preventScroll:true});
  };

  function renderCard(id:string) {
    if(!cards.has(id))return null;
    return <IdeaPorts id={id} active={keyboardSource===id} choose={()=>{
      if(keyboardSource && keyboardSource!==id) {
        connect(keyboardSource,id);
        setKeyboardSource(undefined);
      } else setKeyboardSource(previous=>previous===id?undefined:id);
    }} connect={(to,ports)=>{
      setKeyboardSource(undefined);
      if(to)connect(id,to,ports);
    }}/>;
  }

  function renderSidebar(selected:string|undefined,openComment:(id:string)=>void,openTask:(id:string)=>React.ReactNode, grouped:ReadonlySet<string>, only?:string) {
    const active=selected?.startsWith('idea:') ? selected.slice(5) : undefined;
    return <>{[...cards.values()].filter(card=>only ? card.id===only : !grouped.has(card.id) && (card.text.trim() || connections.some(edge=>edge.from===card.id || edge.to===card.id))).map(card=><details key={card.id} className="qn-idea-sidebar qn-comment-card" data-comment-kind={only ? undefined : card.task?'task':'idea'} open={active===card.id || undefined}>
      <summary>{!only && <NoteCommentKindBadge kind={card.task?'task':'idea'}/>} {only ? '思路与结论' : card.text.split('\n')[0].slice(0,80) || '空白卡片'}</summary>
      {renderControls(card.id,openComment)}
      {openTask(card.id)}
    </details>)}</>;
  }

  function renderControls(id:string,openComment:(id:string)=>void) {
    const outputs=current.outputs[id] ?? [];
    const incoming=connections.filter(edge=>edge.to===id);
    const outgoing=connections.filter(edge=>edge.from===id);
    return <>
      {!!outgoing.length && <ul className="qn-idea-inputs" aria-label="连接到">{outgoing.map(edge=><li key={JSON.stringify([edge.to,edge.input?.id])}>
        <button type="button" onClick={()=>focusCard(edge.to)}>连接到 · {cards.get(edge.to)?.text.slice(0,70) || '空白卡片'}</button>
      </li>)}</ul>}
      {!!incoming.length && <ul className="qn-idea-inputs" aria-label="将引用">{incoming.map(edge=>{
        const options=current.outputs[edge.from] ?? [];
        const newest=options.find(item=>item.id===edge.input?.id);
        const changed=newest && newest.version!==edge.input?.version;
        return <li className="qn-idea-actions" key={JSON.stringify([edge.from,edge.input?.id])}>
          <button type="button" onClick={()=>focusCard(edge.from)}>来源卡片</button>
          <span>{edge.input ? '引用 · '+edge.input.text : '待选结论'}</span>
          {changed && <details><summary>上游有更新</summary><p>新版 · {newest.text}</p>
            <button type="button" onClick={()=>void changeInput(edge,newest.id)}>采用新版</button>
          </details>}
          {!edge.input && !!options.length && <select aria-label="选择上游结论" value="" onChange={event=>void changeInput(edge,event.target.value)}>
            <option value="" disabled>选取结论</option>{options.map(option=><option key={option.id} value={option.id}>{option.text.slice(0,100)}</option>)}
          </select>}
          <button type="button" onClick={()=>void perform(()=>save(draft=>{draft.connections=draft.connections.filter(item=>item.from!==edge.from || item.to!==edge.to || item.input?.id!==edge.input?.id);}))}>断开</button>
        </li>;
      })}</ul>}
      <div className="qn-idea-actions">
        <button type="button" onClick={()=>setDialog({cardId:id,text:''})}>添加结论</button>
        {!!connections.some(edge=>edge.from===id || edge.to===id) && <button type="button" onClick={()=>window.dispatchEvent(new CustomEvent('quandeck:open-note-idea-flow',{detail:{noteId,cardId:id}}))}>在帮你想打开</button>}
        {outputs.map(output=><div className="qn-idea-actions" key={output.id}>
          <button type="button" title={output.text} onClick={()=>setDialog({cardId:id,...output})}>{output.text.slice(0,50)}</button>
          {output.commentId && <button type="button" onClick={()=>openComment(output.commentId!)}>查看出处</button>}
          <button type="button" onClick={()=>makeTask(id,output.id)}>转为任务</button>
          <button type="button" onClick={()=>void perform(async()=>{
            const addition=output.text.split('\n').map(line=>'> '+line).join('\n');
            const origin=new URLSearchParams({card:id,...(output.commentId && {comment:output.commentId})});
            const quote=addition+'\n\n[查看思路出处](#note-idea?'+origin+')';
            if(!latestBody.current.includes(quote))replaceBody(latestBody.current.trimEnd()+'\n\n'+quote+'\n');
            await saveDraft();
          })}>采纳到正文</button>
        </div>)}
      </div>
    </>;
  }

  function commentAction(commentId:string,text:string,cardId?:string) {
    if(!cardId || !cards.has(cardId) || !text.trim())return null;
    return <div className="qn-idea-actions"><button type="button" onMouseDown={event=>event.preventDefault()} onClick={event=>{
      const selection=window.getSelection();
      const container=event.currentTarget.closest('.qn-question-turn,.qn-comment-card')?.querySelector('.qn-comment-body');
      const excerpt=container && container.contains(selection?.anchorNode ?? null) && container.contains(selection?.focusNode ?? null) ? selection?.toString().trim() : '';
      setDialog({cardId,text:(excerpt || text).slice(0,2000),commentId});
    }}>设为结论</button></div>;
  }

  const panel=<>{error && <p role="alert">{error}</p>}{dialog && <dialog ref={ref} className="qn-idea-dialog" aria-label="编辑结论"
    onCancel={event=>{event.preventDefault();if(!busy)setDialog(undefined);}}>
    <form onSubmit={event=>{
      event.preventDefault();
      void perform(async()=>{
        const text=dialog.text.trim();
        if(!text)return;
        const id=dialog.id ?? crypto.randomUUID(),version=crypto.randomUUID();
        await save((draft,storedBody)=>{
          if(!noteIdeaCards(storedBody).has(dialog.cardId))throw Error('卡片已删除。');
          const outputs=draft.outputs[dialog.cardId]??=[];
          const prior=outputs.findIndex(item=>item.id===id);
          const next={id,version,text,commentId:dialog.commentId};
          if(prior<0)outputs.push(next);
          else if(outputs[prior].text!==text || outputs[prior].commentId!==dialog.commentId)outputs[prior]=next;
        });
      });
    }}>
      <label>结论<textarea autoFocus required maxLength={2000} rows={5} value={dialog.text} onChange={event=>setDialog({...dialog,text:event.target.value})}/></label>
      {error && <p role="alert">{error}</p>}
      <div className="qn-idea-actions"><button type="button" disabled={busy} onClick={()=>setDialog(undefined)}>取消</button>
        <button type="submit" disabled={busy}>保存结论</button></div>
    </form>
  </dialog>}</>;
  return {connections, panel, renderCard, renderSidebar, commentAction, inputs:(id:string):IdeaInput[]=>ideaInputs(current,id,ids)};
}
