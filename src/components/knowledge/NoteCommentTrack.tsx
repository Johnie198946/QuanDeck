import {answerAnnotationScope,HtmlAnnotationScope,receiptAnnotationScope} from '../runtime/HtmlAnnotationContext';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { commentMapRoutes } from '../../data/maps/documentMapRoutes';
import { previewAnswerSelection } from '../../../ui/workbench/answerAnchor';
import type { useReadingDetail } from '../../../ui/workbench/ReadingDetailContext';
import { mutateKnowledge } from '../../data/knowledgeStore';
import {TravelReceiptContent} from './TravelReceiptContent';
import {TaskCommentConversation} from './TaskCommentConversation';
import type {Snapshot} from '../../data/types';
import { confirmableNoteReply, isCommentReceipt, noteReplyStatus, receiptSelection, type NoteReceipt, type ReceiptAnchor } from '../../data/noteReceipts';
import { locateRevisionQuote } from '../../data/noteRevision';
import type { KnowledgeLibrary, NoteExpansion, NoteSelection } from '../../data/knowledgeNotes';
import { Icon } from '../ui/Icon';
import { NoteAnswerBody } from './NoteAnswerBody';
import { NoteAnswerCopyButton } from './NoteAnswerCopyButton';
import { NoteRevisionActions } from './NoteRevisionActions';
import { resolveNoteRange } from './noteSelectionRange';
import type { useNoteRevisionEdit } from './useNoteRevisionEdit';
import {projectSpaceTaskActivity} from '../../data/projections/projectSpaceTaskActivity';
import {noteQuestionThreads} from '../../data/noteQuestionThreads';
import {noteCommentIcon, type NoteCommentKind} from './NoteCommentKind';
import './note-comment-track.css';

export type CommentConversation = {
  compose: (answer:NoteExpansion)=>ReactNode;
  pending?: {answerId:string; parentAnswerId:string; question:string; status:ReactNode};
};

type Props = {
  sheet:RefObject<HTMLElement|null>; body:string; indexed:boolean; noteId:string; answers:NoteExpansion[];
  anchors:ReceiptAnchor[]; projects:Snapshot[]; library:KnowledgeLibrary; imageUrls:ReadonlyMap<string,string>;
  revisionEdit:ReturnType<typeof useNoteRevisionEdit>; reading:NonNullable<ReturnType<typeof useReadingDetail>>;
  conversation?:CommentConversation;
  onOpenAnswer:(id:string)=>void; onRead:(id:string)=>void;
  ideaRuns?: import('../../data/noteIdeaFlow').IdeaTaskRun[];
  renderIdeaSidebar?:(selected:string|undefined,open:(id:string)=>void, grouped:ReadonlySet<string>, only?:string)=>ReactNode;
  renderIdeaActions?:(id:string, text:string, cardId?:string)=>ReactNode;
};
interface Comment {
  id:string; title:string; quote:string; at:string; text:string; selection?:NoteSelection; adopted?:NoteSelection;
  answer?:NoteExpansion; receipt?:NoteReceipt; manual?:boolean; acknowledged?:boolean;
}
interface Pin { id:string; x:number; y:number; count:number }

function commentKind(item?:Comment):NoteCommentKind|undefined {
  if(item?.receipt)return 'task';
  if(item?.answer)return item.answer.sourceIdeaId?'idea':'question';
}

export function NoteCommentTrack({sheet,body,indexed,noteId,answers,anchors,projects,library,imageUrls,revisionEdit,reading,conversation,onOpenAnswer,onRead,renderIdeaActions,renderIdeaSidebar,ideaRuns}:Props) {
  const note=library.notes.find(n=>n.id===noteId);
  const comments=useMemo(()=>{
    const rows:Comment[]=(note?.annotations ?? []).map(item=>({id:'manual:'+item.id,title:'我的批注',manual:true,
      quote:item.selection?.quote ?? '',at:item.at,text:item.text,selection:item.selection}));
    for(const answer of answers){
      if(!answer.answer.trim())continue;
      const id='answer:'+answer.id;
      rows.push({id,answer,title:answer.question,quote:answer.selection.quote,at:answer.at,text:answer.answer,
        selection:previewAnswerSelection(body,answer),adopted:note?.commentEdits?.[id]});
    }
    const seen=new Set<string>();
    for(const anchor of anchors){
      for(const row of anchor.receipts){
        if(!isCommentReceipt(row))continue;
        const id='receipt:'+row.id;
        if(seen.has(id))continue;
        seen.add(id);
        rows.push({id,receipt:row,title:row.title,quote:anchor.quote,at:row.at,text:note?.receiptEdits?.[row.id] ?? row.text,acknowledged:!!anchor.acknowledged,
          selection:receiptSelection(anchor,body),adopted:note?.commentEdits?.[id]});
      }
    }
    return rows.sort((a,b)=>b.at.localeCompare(a.at)||a.id.localeCompare(b.id));
  },[answers,anchors,body,note?.commentEdits,note?.annotations,note?.receiptEdits]);
  const projectById=useMemo(()=>new Map(projects.map(project=>[project.project.id,project])),[projects]);
  const open=reading.commentsActive;
  const filtered=comments.filter(item=>reading.commentFilter==='mine' ? item.manual : reading.commentFilter==='ai' ? !item.manual : true);
  const [closedThreads,setClosedThreads]=useState<ReadonlySet<string>>(new Set());
  const activeId=open ? (filtered.some(row=>row.id===reading.commentId) ? reading.commentId : filtered[0]?.id) : undefined;
  const visibleAnswers=filtered.flatMap(item=>item.answer?[item.answer]:[]);
  const byAnswer=new Map(filtered.flatMap(item=>item.answer?[[item.answer.id,item] as const]:[]));
  const threads=noteQuestionThreads(visibleAnswers);
  type Thread=(typeof threads)[number];
  const groupedIdeas=new Set(threads.flatMap(thread=>thread.ideaId?[thread.ideaId]:[]));
  const taskGroups=new Map<string,Comment[]>();
  const taskKey=(item:Comment)=>JSON.stringify([item.receipt?.projectId,item.receipt?.taskId,item.receipt?.itemId]);
  for(const item of filtered) {
    if(!item.receipt?.replyTurn)continue;
    const key=taskKey(item);
    const group=taskGroups.get(key);
    if(group)group.unshift(item);
    else taskGroups.set(key,[item]);
  }
  type VisibleRow={item:Comment;thread?:Thread;task?:Comment[]};
  const rows:VisibleRow[]=[
    ...filtered.flatMap<VisibleRow>(item=>{
      if(item.answer)return [];
      const task=item.receipt?.replyTurn ? taskGroups.get(taskKey(item)) : undefined;
      return task && task.length>1 ? task[0]===item?[{item,task}]:[] : [{item}];
    }),
    ...threads.map<VisibleRow>(thread=>({item:byAnswer.get(thread.first.id)!,thread})),
  ].sort((a,b)=>(b.thread?.turns.at(-1)?.at ?? b.task?.at(-1)?.at ?? b.item.at).localeCompare(a.thread?.turns.at(-1)?.at ?? a.task?.at(-1)?.at ?? a.item.at));
  function openThread(thread:{key:string}) {
    setClosedThreads(previous=>{const next=new Set(previous);next.delete(thread.key);return next;});
  }
  const [changingFollowUp,setChangingFollowUp]=useState(false);
  async function moveFollowUp(id:string, restore=false) {
    if(changingFollowUp)return;
    setChangingFollowUp(true);
    setFeedbackError('');
    try {
      const saved=await mutateKnowledge(library=>{
        const note=library.notes.find(item=>item.id===noteId);
        if(!note)throw Error('笔记已移除');
        if(restore) {
          const entry=note.removedFollowUps?.find(item=>item.answer.id===id);
          if(!entry)return;
          if(!note.expansions.some(answer=>answer.id===id))note.expansions.splice(entry.index,0,entry.answer);
          note.removedFollowUps=note.removedFollowUps?.filter(item=>item.answer.id!==id);
        } else {
          const index=note.expansions.findIndex(answer=>answer.id===id && answer.parentAnswerId);
          if(index<0)return;
          const [answer]=note.expansions.splice(index,1);
          note.removedFollowUps=[...(note.removedFollowUps ?? []),{answer,index}];
        }
      });
      if(restore && saved.notes.find(item=>item.id===noteId)?.expansions.some(answer=>answer.id===id)) {
        reading.open({kind:'comments',id:'answer:'+id});
      }
    } catch { setFeedbackError(restore?'恢复追问失败，请重试。':'删除追问失败，请重试。'); }
    finally { setChangingFollowUp(false); }
  }
  const [connector,setConnector]=useState<{path:string;x:number;y:number;startX:number;startY:number}>();
  const [expandedAnswer,setExpandedAnswer]=useState<string>();
  const [feedbackError,setFeedbackError]=useState('');
  async function setFeedback(id:string,v:'up'|'down') {
    setFeedbackError('');
    try {
      await mutateKnowledge(library=>{
        const saved=library.notes.find(n=>n.id===noteId);
        if (!saved) throw Error('笔记已移除');
        const next={...saved.commentFeedback};
        if(next[id]===v)delete next[id];else next[id]=v;
        saved.commentFeedback=next;
      });
    } catch { setFeedbackError('反馈保存失败，请重试。'); }
  }
  const [pins,setPins]=useState<Pin[]>([]);
  const activeCard=useRef<HTMLElement>(null);
  const ranges=useRef(new Map<string,Range>());
  function activate(id:string,el:HTMLElement) {
    if(reading.commentHost?.contains(el)){
      const range=ranges.current.get(id);
      const rect=Array.from(range?.getClientRects() ?? []).filter(r=>r.width && r.height).at(-1);
      const scroller=sheet.current?.closest<HTMLElement>('.qr-reading-main');
      if(rect && scroller){
        const viewport=scroller.getBoundingClientRect();
        if(rect.top<viewport.top || rect.bottom>viewport.bottom)scroller.scrollBy(0,rect.top-viewport.top-(viewport.height-rect.height)/2);
      }
    }
    const thread=threads.find(group=>group.turns.some(answer=>'answer:'+answer.id===id));
    if(thread)openThread(thread);
    const row=comments.find(item=>item.id===id);
    if(row?.receipt)openThread({key:'task:'+taskKey(row)});
    reading.open({kind:'comments',id},el);
    const receipt=comments.find(item=>item.id===id)?.receipt;
    if(receipt && !receipt.silent)onRead(receipt.id);
  }
  const selectRef=useRef(activate);
  useLayoutEffect(()=>{selectRef.current=activate;});
  useLayoutEffect(()=>{
    const host=reading.commentHost,card=activeCard.current;
    if(!activeId || !host || !card)return;
    // Scroll the thread, without moving the selected passage on the left.
    const delta=card.getBoundingClientRect().top-host.getBoundingClientRect().top-12;
    host.scrollTop+=delta;
  },[activeId,reading.commentHost]);

  useEffect(()=>{
    if (!activeId || !reading.commentHost) {setConnector(undefined);return;}
    let frame=0;
    const panel=reading.commentHost;
    const editor=sheet.current?.closest('.qr-reading-main');
    function measure(){
      frame=0;
      const card=activeCard.current?.getBoundingClientRect();
      const selection=Array.from(ranges.current.get(activeId!)?.getClientRects() ?? []).filter(rect=>rect.width).at(-1);
      const left=editor?.getBoundingClientRect();
      const right=panel.getBoundingClientRect();
      if (!card || !selection || !left || right.left<=left.left || selection.bottom<left.top ||
          selection.top>left.bottom || card.bottom<right.top || card.top>right.bottom) {
        setConnector(undefined);return;
      }
      const x=card.left,y=Math.max(right.top+7,Math.min(card.top+58,right.bottom-10));
      const startX=selection.right,startY=(selection.top+selection.bottom)/2;
      const middle=(x+startX)/2;
      const path='M '+startX+' '+startY+' C '+middle+' '+startY+', '+middle+' '+y+', '+x+' '+y;
      setConnector(previous=>previous?.path===path ? previous : {path,x,y,startX,startY});
    }
    const schedule=()=>{if(!frame)frame=requestAnimationFrame(measure);};
    document.addEventListener('scroll',schedule,true);
    window.addEventListener('resize',schedule);
    const observer=new ResizeObserver(schedule);
    observer.observe(panel);
    if (editor) observer.observe(editor);
    schedule();
    return ()=>{observer.disconnect();cancelAnimationFrame(frame);document.removeEventListener('scroll',schedule,true);window.removeEventListener('resize',schedule);};
  },[activeId,reading.commentHost,sheet,pins]);

  useEffect(()=>{
    const root=sheet.current,editor=root?.querySelector<HTMLElement>('.qd-writer-content'),seed=root?.querySelector<HTMLElement>('[data-note-source]');
    if(!root || !editor || !seed)return;
    let frame=0,dirty=true;
    const paints=['qn-comment-range','qn-task-range','qn-comment-applied','qn-comment-active','qn-task-active'];
    function measure(){
      if(!editor || !root || !seed || !root.offsetWidth)return;
      if(dirty){
        dirty=false;
        ranges.current.clear();
        const colors:Range[][]=paints.map(()=>[]);
        if(indexed)for(const item of comments){
          const selection=item.adopted ?? item.selection;
          if(!selection || locateRevisionQuote(body,selection)===undefined)continue;
          const range=resolveNoteRange(editor,seed,body,selection);
          if(!range)continue;
          ranges.current.set(item.id,range);
          const paint=item.adopted ? 2 : item.id===activeId ? (item.receipt ? 4 : 3) : (item.receipt ? 1 : 0);
          colors[paint].push(range);
        }
        if(typeof Highlight==='function')colors.forEach((list,i)=>{
          const h=new Highlight(...list);h.priority=5+i;CSS.highlights.set(paints[i],h);
        });
      }
      const bounds=root.getBoundingClientRect(), ed=editor.getBoundingClientRect();
      const scale=bounds.width/root.offsetWidth || 1, points:Pin[]=[];
      const rail=Math.min(ed.right+4,bounds.right-30,(root.closest('.qr-reading-main')?.getBoundingClientRect().right ?? Infinity)-28);
      for(const [id,range] of ranges.current){
        const rect=Array.from(range.getClientRects()).filter(r=>r.width && r.height).at(-1);
        if(!rect)continue;
        const y=Math.round(((rect.top+rect.bottom)/2-bounds.top)/scale);
        const next=points.find(p=>Math.abs(p.y-y)<19);
        if(next){next.count++;if(id===activeId)next.id=id;}
        else points.push({id,y,x:Math.round((rail-bounds.left)/scale),count:1});
      }
      setPins(prev=>prev.length===points.length && prev.every((p,i)=>p.id===points[i].id && p.x===points[i].x && p.y===points[i].y && p.count===points[i].count)?prev:points);
    }
    const queue=()=>{if(!frame)frame=requestAnimationFrame(()=>{frame=0;measure();});};
    const resize=new ResizeObserver(queue);resize.observe(editor);resize.observe(root);
    const mutation=new MutationObserver(()=>{dirty=true;queue();});
    mutation.observe(editor,{childList:true,characterData:true,subtree:true});
    mutation.observe(seed,{childList:true,characterData:true,subtree:true});
    const select=(e:MouseEvent)=>{
      if(e.button || !window.getSelection()?.isCollapsed || (e.target as Element)?.closest('a,button,input,[contenteditable=false]'))return;
      for(const [id,range] of ranges.current){
        if([...range.getClientRects()].some(r=>e.clientX>=r.left && e.clientX<=r.right && e.clientY>=r.top && e.clientY<=r.bottom)){
          selectRef.current(id,editor);break;
        }
      }
    };
    editor.addEventListener('click',select);
    editor.addEventListener('scroll',queue,true);
    measure();
    return ()=>{resize.disconnect();mutation.disconnect();cancelAnimationFrame(frame);
      editor.removeEventListener('click',select);editor.removeEventListener('scroll',queue,true);
      paints.forEach(name=>globalThis.CSS?.highlights?.delete(name));};
  },[sheet,body,indexed,comments,activeId]);

  const content=useRef<HTMLDivElement>(null);
  const active=comments.find(item=>item.id===activeId);
  const connectorHost = reading.commentHost?.closest('.qr-editor-workspace') ?? sheet.current;
  const setMapRoutes=reading.setCommentRoutes;
  useLayoutEffect(()=>{
    if(open)setMapRoutes(active ? commentMapRoutes(active.text,body,active.selection) : []);
  },[active,body,open,setMapRoutes]);
  useEffect(()=>{
    if(open && !active && comments[0])reading.open({kind:'comments',id:comments[0].id});
  },[open,active,comments,reading]);
  return <>
    <div className="qn-comment-pins" aria-label="原文批注">{pins.map(pin=>{
      const item=comments.find(c=>c.id===pin.id);
      if(!item)return null;
      return <button key={pin.id} type="button" className="qn-comment-pin" data-comment-id={item.id} data-result-kind={item.receipt?'task':item.answer?'answer':undefined} data-comment-kind={commentKind(item)} data-selected={item.id===activeId}
        aria-label={'查看批注 '+item.title} aria-expanded={item.id===activeId} aria-controls={reading.commentPanelId}
        style={{left:pin.x,top:pin.y}} onClick={e=>activate(item.id,e.currentTarget)}>
        <Icon name={noteCommentIcon(commentKind(item))} size={13}/>{pin.count>1 && <small>{pin.count}</small>}
        {item.acknowledged && <span className="qn-comment-ack" title="Agent 已受理"><Icon name="check" size={9}/></span>}
      </button>;
    })}</div>
    {open && connector && connectorHost && createPortal(<svg className="qn-comment-connector" data-result-kind={active?.receipt?'task':active?.answer?'answer':undefined} data-comment-kind={commentKind(active)} aria-hidden="true">
      <path d={connector.path}/><circle cx={connector.startX} cy={connector.startY} r={3}/><circle cx={connector.x} cy={connector.y} r={3.5}/>
    </svg>,connectorHost)}
    {open && reading.commentHost && createPortal(<><header className="qn-thread-heading">
      {reading.commentFilter==='mine'?'我的批注':reading.commentFilter==='ai'?'AI 与任务':'全部批注'} <small>{rows.length}</small>
    </header>
    {reading.commentFilter!=='mine' && renderIdeaSidebar?.(reading.commentId,id=>reading.open({kind:'comments',id}),groupedIdeas)}
    {feedbackError && <p role="alert">{feedbackError}</p>}
    {!!note?.removedFollowUps?.length && <details className="qn-removed-follow-ups">
      <summary>已删除的追问（{note.removedFollowUps.length}）</summary>
      <ul>{note.removedFollowUps.map(({answer})=><li key={answer.id}>
        <span>{answer.question.split('\n')[0].slice(0,100)}</span>
        <button type="button" disabled={changingFollowUp} onClick={()=>void moveFollowUp(answer.id,true)}>恢复追问</button>
      </li>)}</ul>
    </details>}
    {!filtered.length && comments.length>0 && <p className="qr-context-empty">此筛选下没有批注。</p>}
    {rows.map(({item,thread,task})=>{
      if(task) {
        const key='task:'+taskKey(item),latest=task.at(-1)!;
        const expanded=task.some(turn=>turn.id===activeId) && !closedThreads.has(key);
        const project=item.receipt && projectById.get(item.receipt.projectId);
        const followups=project && item.receipt
          ? projectSpaceTaskActivity(project,item.receipt.taskId,item.receipt.itemId).filter(event=>event.kind==='submission' && event.actor==='user')
          : [];
        return <section key={key} ref={expanded?activeCard:undefined} className="qn-question-collection" data-question-collection={key} data-comment-kind="task">
          {collectionHeader(key,'任务',item.quote || item.title,task.length,expanded,latest.id)}
          {expanded && <div className="qn-question-turns">{task.map((turn,index)=>{
            const previous=task[index-1];
            const prompts=previous ? followups.filter(event=>event.at>previous.at && event.at<=turn.at) : [];
            return renderTurn(turn,true,undefined,true,index===task.length-1,prompts.map(event=>event.body ?? '').filter(Boolean));
          })}</div>}
        </section>;
      }
      const grouped=thread && (thread.turns.length>1 || !!thread.ideaId);
      if(!thread || !grouped)return renderTurn(item,item.id===activeId,item.answer);
      const ownTurn=thread.turns.some(answer=>'answer:'+answer.id===activeId);
      const selectedIdea=!!thread.ideaId && reading.commentId==='idea:'+thread.ideaId;
      const expanded=(ownTurn || selectedIdea) && !closedThreads.has(thread.key);
      const latest=thread.turns.at(-1)!;
      const ideaTitle=thread.first.question.split('\n')[0];
      return <section key={thread.key} ref={expanded?activeCard:undefined} className="qn-question-collection" data-question-collection={thread.key} data-comment-kind={thread.ideaId?'idea':'question'}>
        {collectionHeader(thread.key,thread.ideaId?'想法':'提问',ideaTitle,thread.turns.length,expanded,'answer:'+latest.id)}
        {expanded && thread.ideaId && renderIdeaSidebar?.(thread.key,id=>reading.open({kind:'comments',id}),groupedIdeas,thread.ideaId)}
        {expanded && <div className="qn-question-turns">{thread.turns.map(answer=>{
          const turn=byAnswer.get(answer.id)!;
          return renderTurn(turn,true,answer.id===latest.id?latest:undefined,true);
        })}</div>}
      </section>;
    })}</>,reading.commentHost)}
  </>;

  function collectionHeader(key:string,tag:string,title:string,count:number,expanded:boolean,latestId:string) {
    return <button type="button" className="qn-question-summary" aria-expanded={expanded} onClick={event=>{
      if(expanded) setClosedThreads(previous=>new Set([...previous,key]));
      else {
        openThread({key});
        reading.open({kind:'comments',id:latestId},event.currentTarget);
      }
    }}>
      <span className="qn-idea-kind">{tag}</span>
      <strong>{title}</strong><small>{count} 轮</small>
      <Icon name="chevron-down" size={15}/>
    </button>;
  }

  function renderTurn(item:Comment,current:boolean,tail?:NoteExpansion,grouped=false,showTaskComposer=true,prompts:string[] = []) {
      const activeTurn=item.id===activeId;
      const kind=commentKind(item);
      const pending=tail && conversation?.pending?.parentAnswerId===tail.id ? conversation.pending : undefined;
      const available=!!item.selection && locateRevisionQuote(body,item.selection)!==undefined;
      const title= grouped || item.answer?.sourceIdeaId ? item.title : item.quote || item.title;
      const canToggle=revisionEdit.active && revisionEdit.commentId===item.id;
      const project=item.receipt && projectById.get(item.receipt.projectId);
      const reply=item.receipt?.replyTurn && project ? confirmableNoteReply(project,item.receipt) : undefined;
      const replyStatus=item.receipt && noteReplyStatus(item.receipt,reply);
      const inputs=item.answer?.ideaInputs ?? ideaRuns?.find(run=>run.projectId===item.receipt?.projectId && run.taskId===item.receipt?.taskId)?.inputs;
      const detailLabel=item.answer?'回答详情':'查看任务详情';
      const replyContent=<NoteAnswerBody runId={item.receipt?.replyTurn?.runId ?? item.receipt?.entry?.runId} full text={item.text} noteId={noteId} files={note?.attachments} expansion={item.answer} library={library} imageUrls={imageUrls}/>;
      return <article key={item.id} ref={activeTurn && !grouped?activeCard:undefined} className={grouped?'qn-question-turn':'qn-comment-card'} data-result-kind={item.receipt?'task':item.answer?'answer':undefined} data-comment-id={item.id} data-comment-kind={kind} data-active={activeTurn} data-author={item.manual?'mine':'ai'}>
        {prompts.map((prompt,index)=><p className="qn-question-prompt" key={index}>{prompt}</p>)}
        <header className="qn-comment-meta">
          <strong className="qn-comment-author">{item.manual?<><i>我</i>我的批注</>:<><Icon name={noteCommentIcon(kind)} size={16}/><span className="qn-idea-kind">{item.answer?.sourceIdeaId?'想法':item.answer?'提问':'任务'}</span></>}</strong>
          <time dateTime={item.at}>{new Date(item.at).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})}</time>
          {item.adopted && <small>已采纳</small>}
          {replyStatus && <span className="qnr-badge-state" data-state={replyStatus}>{replyStatus==='已确认'?'已确认回复':replyStatus}</span>}
          {!item.manual && <div className="qn-comment-tools">
            {current && item.answer?.parentAnswerId && <button type="button" className="qn-comment-tool" title="删除追问" aria-label="删除追问"
              disabled={changingFollowUp} onClick={()=>void moveFollowUp(item.answer!.id)}><Icon name="trash" size={16}/></button>}
            <NoteAnswerCopyButton answer={item.text} iconOnly/>
            <button type="button" className="qn-comment-tool" title={detailLabel} aria-label={detailLabel} onClick={event=>{
              if (item.answer) onOpenAnswer(item.answer.id);
              else if (item.receipt) reading.open({kind:'messages',receiptIds:[item.receipt.id]},event.currentTarget);
            }}><Icon name="expand" size={16}/></button>
          </div>}
        </header>
        <blockquote className="qn-comment-quote">
          <button type="button" className="qn-comment-head" aria-expanded={current} aria-label={'查看批注 '+item.title}
            onClick={event=>activate(item.id,event.currentTarget)}>{title}</button>
        </blockquote>
        {!current && item.manual && <p className="qn-manual-comment"><Icon name="message" size={15}/>{item.text}</p>}
        {current && <HtmlAnnotationScope scope={item.answer ? answerAnnotationScope(noteId,item.answer.id) :
          item.receipt && project && !project.tasks[item.receipt.taskId]?.manualClosure ? receiptAnnotationScope(item.receipt) : undefined}
          source={item.receipt?.replyTurn ?? (item.receipt?.entry?.sessionId ? {sessionId:item.receipt.entry.sessionId,runId:item.receipt.entry.runId}:undefined)}>
          {!item.manual && <hr className="qn-comment-divider"/>}
          {!item.manual && item.title!==title && <h3>{item.title}</h3>}
          {!!inputs?.length && <details className="qn-idea-actions"><summary>本次引用的结论</summary><ul>{inputs.map(input=><li key={input.version}>{input.text}</li>)}</ul></details>}
          <div className="qn-comment-body" data-expanded={expandedAnswer===item.id || undefined} ref={activeTurn?content:undefined}>{item.manual ? <p className="qn-manual-comment"><Icon name="message" size={15}/>{item.text}</p> : item.receipt
            ? <TravelReceiptContent reply={item.receipt} body={item.text} edited={note?.receiptEdits?.[item.receipt.id]!==undefined && item.text!==item.receipt.text}>{replyContent}</TravelReceiptContent>
            : replyContent}</div>
          {!item.manual && !available && !item.adopted && <p className="qn-comment-status">原选段已更改</p>}
          {canToggle && <div className="qn-comment-status"><button type="button" onClick={()=>void revisionEdit.toggle()}>{revisionEdit.undone?'重做替换':'撤销替换'}</button>{revisionEdit.issue && <span role="alert">{revisionEdit.issue}</span>}</div>}
          {!item.manual && <div className="qn-comment-footer">
            {item.answer && !item.answer.insertedIntoBodyAt && <button type="button" onClick={()=>void reading.insertCommentAnswer(item.answer!.id).catch(()=>setFeedbackError('插入正文失败，请重试。'))}><Icon name="enter" size={15}/>插入到正文</button>}
            {item.answer && <button type="button" aria-expanded={expandedAnswer===item.id} onClick={()=>setExpandedAnswer(expandedAnswer===item.id?undefined:item.id)}><Icon name="list-bullets" size={15}/>{expandedAnswer===item.id?'收起段落':'展开为段落'}</button>}
            <div className="qn-comment-feedback">
              <button type="button" aria-label="有帮助" aria-pressed={note?.commentFeedback?.[item.id]==='up'} onClick={()=>void setFeedback(item.id,'up')}><Icon name="thumb-up" size={16}/></button>
              <button type="button" aria-label="无帮助" aria-pressed={note?.commentFeedback?.[item.id]==='down'} onClick={()=>void setFeedback(item.id,'down')}><Icon name="thumb-down" size={16}/></button>
            </div>
          </div>}
          {!item.manual && renderIdeaActions?.(item.id,item.text,item.answer?.sourceIdeaId ?? ideaRuns?.find(run=>run.projectId===item.receipt?.projectId && run.taskId===item.receipt?.taskId)?.cardId)}
          {!item.manual && activeTurn && available && !item.adopted && <NoteRevisionActions key={item.id} selectionFirst content={content} markdown={item.text}
            target={{selection:item.selection!,apply:(selection,replacement)=>revisionEdit.apply(selection,replacement,{commentId:item.id})}}/>}
          {item.receipt && project && showTaskComposer && <TaskCommentConversation row={item.receipt} project={project} reply={reply}/>}
          {item.answer && tail && conversation && <section className="qn-comment-chat" aria-label="批注对话"
            onSubmitCapture={()=>reading.open({kind:'comments',id:item.id})}>
            {pending && <section className="qn-comment-turn"><h3>{pending.question}</h3>{pending.status}</section>}
            {conversation.compose(tail)}
          </section>}
        </HtmlAnnotationScope>}
      </article>;
  }
}
