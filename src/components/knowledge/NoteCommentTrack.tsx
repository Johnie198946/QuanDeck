import {NoteChat,type ChatComposerSource,type ChatThread} from './NoteChat';
import {taskDisplayTitle} from '../../data/taskDisplayTitle';
import {readableBlocks} from '../../../ui/workbench/NoteBlocks';
import {replyHighlights} from '../../data/projections/replyHighlights';
import {TaskOwnerMark} from '../projects/TaskOwnerMark';
import {atlasNoteMap} from '../../data/maps/confirmedRoute';
import {noteQuoteLabel} from '../../data/noteDispatchPictures';
import {AnswerDelete,RemovedAnswers} from './AnswerDelete';
import {AnswerBookmark} from './AnswerBookmark';
import {QuestionAgent} from './QuestionContext';
import {answerAnnotationScope,HtmlAnnotationScope,receiptAnnotationScope} from '../runtime/HtmlAnnotationContext';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import {NoteCommentLinks, type CommentPin} from './NoteCommentLinks';
import { commentMapRoutes } from '../../data/maps/documentMapRoutes';
import { previewAnswerSelection } from '../../../ui/workbench/answerAnchor';
import type { useReadingDetail } from '../../../ui/workbench/ReadingDetailContext';
import { mutateKnowledge } from '../../data/knowledgeStore';
import {TaskReplyActions} from '../projects/TaskReplyActions';
import type {Snapshot} from '../../data/types';
import { confirmableNoteReply, isCommentReceipt, isUnreadReceipt, noteReplyStatus, receiptSelection, type NoteReceipt, type ReceiptAnchor } from '../../data/noteReceipts';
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

export type CommentConversation=ChatComposerSource;

type Props = {
  sheet:RefObject<HTMLElement|null>; body:string; indexed:boolean; noteId:string; answers:NoteExpansion[];
  anchors:ReceiptAnchor[]; projects:Snapshot[]; library:KnowledgeLibrary; imageUrls:ReadonlyMap<string,string>;
  revisionEdit:ReturnType<typeof useNoteRevisionEdit>; reading:NonNullable<ReturnType<typeof useReadingDetail>>;
  conversation?:CommentConversation;
  onOpenAnswer:(id:string)=>void; onRead:(id:string)=>void;
  ideaRuns?: import('../../data/noteIdeaFlow').IdeaTaskRun[];
  renderIdeaSidebar?:(selected:string|undefined,open:(id:string)=>void, grouped:ReadonlySet<string>, only?:string)=>ReactNode;
};
interface Comment {
  id:string; title:string; quote:string; at:string; text:string; selection?:NoteSelection; adopted?:NoteSelection;
  answer?:NoteExpansion; receipt?:NoteReceipt; edited?:boolean; manual?:boolean; acknowledged?:boolean;
}

// An adopted passage is now editable prose. Its source belongs in the margin,
// as do multi-paragraph selections that would make the entire page a link.
function marginOnly(item:Comment) {
  const quote=item.selection?.quote ?? '';
  return !!item.adopted || !!item.answer?.insertedIntoBodyAt || quote.includes('\n') || quote.length>72;
}

function commentKind(item?:Comment):NoteCommentKind|undefined {
  if(item?.receipt)return 'task';
  if(item?.answer)return item.answer.sourceIdeaId?'idea':'question';
}

export function NoteCommentTrack({sheet,body,indexed,noteId,answers,anchors,projects,library,imageUrls,revisionEdit,reading,conversation,onOpenAnswer,onRead,renderIdeaSidebar,ideaRuns}:Props) {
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
        rows.push({id,receipt:row,title:row.title,quote:anchor.quote,at:row.at,text:note?.receiptEdits?.[row.id] ?? row.text,edited:note?.receiptEdits?.[row.id]!==undefined,acknowledged:!!anchor.acknowledged,
          selection:receiptSelection(anchor,body),adopted:note?.commentEdits?.[id]});
      }
    }
    return rows.sort((a,b)=>b.at.localeCompare(a.at)||a.id.localeCompare(b.id));
  },[answers,anchors,body,note?.commentEdits,note?.annotations,note?.receiptEdits]);
  const positions=useMemo(()=>new Map(comments.map(item=>{
    const selection=item.adopted ?? item.selection;
    const start=selection && locateRevisionQuote(body,selection);
    // Keep the sidebar ordered by the same edge as its margin pins, even
    // when a short question sits inside a long adopted answer.
    return [item.id,start ?? Infinity];
  })),[comments,body]);
  const projectById=useMemo(()=>new Map(projects.map(project=>[project.project.id,project])),[projects]);
  const open=reading.commentsActive;
  const unread=new Set(comments.filter(row=>row.receipt && isUnreadReceipt(row.receipt,note?.readReceiptIds)).map(row=>row.id));
  const filtered=reading.chatActive?comments.filter(item=>!item.manual):comments.filter(item=>reading.commentFilter==='mine' ? item.manual : reading.commentFilter==='ai' ? !item.manual : true);
  // A fold belongs to this open request and this version of the thread only.
  // Reopening the same turn from the note or receiving another turn reveals it.
  const [fold,setFold]=useState<{target:typeof reading.commentTarget; latestId:string}>();
  const foldedId=fold && fold.target===reading.commentTarget ? fold.latestId : undefined;
  const commentId=reading.commentTarget?.id;
  const selected=filtered.some(row=>row.id===commentId);
  const progress=reading.commentFilter!=='mine' && reading.taskProgress;
  const showProgress=!!progress && !selected;
  const activeId=open && !showProgress ? (selected ? commentId : filtered[0]?.id) : undefined;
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
  ].sort(({item:a},{item:b})=>positions.get(a.id)!-positions.get(b.id)! || a.at.localeCompare(b.at) || a.id.localeCompare(b.id));
  const chatThreads:ChatThread[]=reading.chatActive?rows.flatMap(({item,thread,task})=>{
    if(item.manual)return [];
    const turns=task??thread?.turns.map(answer=>byAnswer.get(answer.id)!)??[item];
    // Several tasks can start from exactly the same paragraph. Identify the
    // conversation by its task, while retaining the original passage below.
    const source=item.receipt&&projectById.get(item.receipt.projectId)?.tasks[item.receipt.taskId];
    const title=source?taskDisplayTitle(source,[item.title]):thread?.first.question||item.quote||item.title;
    return [{title:noteQuoteLabel(readableBlocks(title)).slice(0,180),turns}];
  }):[];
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
  const [pins,setPins]=useState<CommentPin[]>([]);
  const activeCard=useRef<HTMLElement>(null);
  const ranges=useRef(new Map<string,Range>());
  function activate(id:string,el:HTMLElement) {
    if(reading.commentHost?.contains(el)){
      const range=ranges.current.get(id);
      const rect=Array.from(range?.getClientRects() ?? []).find(r=>r.width && r.height);
      const scroller=sheet.current?.closest<HTMLElement>('.qr-reading-main');
      if(rect && scroller){
        const viewport=scroller.getBoundingClientRect();
        if(rect.top<viewport.top || rect.bottom>viewport.bottom)scroller.scrollBy(0,rect.top-viewport.top-(viewport.height-rect.height)/2);
      }
    }
    reading.open({kind:'comments',id},el);
    const receipt=comments.find(item=>item.id===id)?.receipt;
    if(receipt && isUnreadReceipt(receipt,note?.readReceiptIds))onRead(receipt.id);
  }
  const selectRef=useRef(activate);
  useLayoutEffect(()=>{selectRef.current=activate;});
  useLayoutEffect(()=>{
    const host=reading.commentHost,card=activeCard.current;
    if(host && open && showProgress){
      const target=Array.from(host.querySelectorAll<HTMLElement>('[data-progress-id]'))
        .find(card=>card.dataset.progressId===reading.commentTarget?.id);
      if(target){
        target.focus({preventScroll:true});
        host.scrollTop+=target.getBoundingClientRect().top-host.getBoundingClientRect().top-12;
      } else host.scrollTop=host.scrollHeight;
    }
    if(!activeId || !host || !card)return;
    if(reading.commentTarget?.reveal && activeId===reading.commentTarget.id) {
      const rect=Array.from(ranges.current.get(activeId)?.getClientRects()??[]).find(r=>r.width && r.height);
      const scroller=sheet.current?.closest<HTMLElement>('.qr-reading-main');
      if(rect && scroller)scroller.scrollBy(0,rect.top-scroller.getBoundingClientRect().top-64);
    }
    // Scroll the thread, without moving the selected passage on the left.
    const turn=card.querySelector<HTMLElement>('.qn-question-turn[data-active=true]');
    const target=turn && card.offsetHeight>host.clientHeight && !card.querySelector('.qn-turn-picker') ? turn : card;
    const delta=target.getBoundingClientRect().top-host.getBoundingClientRect().top-12;
    host.scrollTop+=delta;
  },[activeId,reading.commentHost,reading.commentTarget,open,showProgress,foldedId]);

  useEffect(()=>{
    const root=sheet.current,editor=root?.querySelector<HTMLElement>('.qd-writer-content'),seed=root?.querySelector<HTMLElement>('[data-note-source]');
    if(!root || !editor || !seed)return;
    let frame=0,dirty=true;
    const paints=['qn-comment-range','qn-task-range','qn-comment-active','qn-task-active'];
    const inline=new Map<string,Range>();
    function measure(){
      if(!editor || !root || !seed || !root.offsetWidth)return;
      if(dirty){
        dirty=false;
        ranges.current.clear();
        inline.clear();
        const colors:Range[][]=paints.map(()=>[]);
        if(indexed)for(const item of comments){
          const selection=item.adopted ?? item.selection;
          if(!selection || positions.get(item.id)===Infinity)continue;
          const range=resolveNoteRange(editor,seed,body,selection);
          if(!range)continue;
          ranges.current.set(item.id,range);
          if(marginOnly(item))continue;
          inline.set(item.id,range);
          const paint=(item.id===activeId ? 2 : 0)+(item.receipt ? 1 : 0);
          colors[paint].push(range);
        }
        if(typeof Highlight==='function')colors.forEach((list,i)=>{
          const h=new Highlight(...list);h.priority=5+i;CSS.highlights.set(paints[i],h);
        });
      }
      const bounds=root.getBoundingClientRect(), ed=editor.getBoundingClientRect();
      const scale=bounds.width/root.offsetWidth || 1, points:CommentPin[]=[];
      // Align the right edge so a multi-turn count cannot clip the check mark.
      const rail=Math.min(ed.right+28,bounds.right-6,(root.closest('.qr-reading-main')?.getBoundingClientRect().right ?? Infinity)-6);
      for(const [id,range] of ranges.current){
        const rect=Array.from(range.getClientRects()).find(r=>r.width && r.height);
        if(!rect)continue;
        const y=Math.round(((rect.top+rect.bottom)/2-bounds.top)/scale);
        const next=points.find(p=>Math.abs(p.y-y)<19);
        if(next){next.ids.push(id);if(id===activeId)next.id=id;}
        else points.push({id,ids:[id],y,x:Math.round((rail-bounds.left)/scale)});
      }
      setPins(prev=>prev.length===points.length && prev.every((p,i)=>{
        const point=points[i];
        return p.id===point.id && p.x===point.x && p.y===point.y &&
          p.ids.length===point.ids.length && p.ids.every((id,j)=>id===point.ids[j]);
      }) ? prev : points);
    }
    const queue=()=>{if(!frame)frame=requestAnimationFrame(()=>{frame=0;measure();});};
    const resize=new ResizeObserver(queue);resize.observe(editor);resize.observe(root);
    const mutation=new MutationObserver(()=>{dirty=true;queue();});
    mutation.observe(editor,{childList:true,characterData:true,subtree:true});
    mutation.observe(seed,{childList:true,characterData:true,subtree:true});
    const select=(e:MouseEvent)=>{
      if(e.button || !window.getSelection()?.isCollapsed || (e.target as Element)?.closest('a,button,input,[contenteditable=false]'))return;
      for(const [id,range] of inline){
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
  },[sheet,body,indexed,comments,positions,activeId]);

  const content=useRef<HTMLDivElement>(null);
  const active=comments.find(item=>item.id===activeId);
  const setMapRoutes=reading.setCommentRoutes;
  useLayoutEffect(()=>{
    if(!open)return;
    if(!selected){setMapRoutes([]);return;}
    const authored=(active?.receipt?.travelCards ?? active?.answer?.travelCards)?.flatMap(card=>
      card.kind==='route' && card.provider!=='amap' ? [{title:card.title,route:atlasNoteMap(card)}] : []);
    setMapRoutes(authored?.length ? authored : active ? commentMapRoutes(active.text,body,active.selection) : []);
  },[active,body,open,selected,setMapRoutes]);
  return <>
    <div className="qn-comment-pins" aria-label="原文批注">{pins.map(pin=>{
      const attention=pin.ids.find(id=>unread.has(id));
      const item=comments.find(c=>c.id===(attention??pin.id));
      if(!item)return null;
      return <button key={pin.id} type="button" className="qn-comment-pin" data-new={!!attention} data-comment-id={item.id} data-result-kind={item.receipt?'task':item.answer?'answer':undefined} data-comment-kind={commentKind(item)} data-selected={item.id===activeId}
        aria-label={'查看批注 '+item.title} aria-expanded={item.id===activeId} aria-controls={reading.commentPanelId}
        style={{left:pin.x,top:pin.y}} onClick={e=>activate(item.id,e.currentTarget)}>
        <Icon name={noteCommentIcon(commentKind(item))} size={13}/>{pin.ids.length>1 && <small>{pin.ids.length}</small>}
        {(item.adopted || item.acknowledged) && <span className="qn-comment-ack" title={item.adopted?'已采纳':'Agent 已受理'}><Icon name="check" size={9}/></span>}
      </button>;
    })}</div>
    {reading.chatActive&&reading.chatHost&&createPortal(<NoteChat noteId={noteId} threads={chatThreads} projects={projectById}
      selected={reading.chatTarget} conversation={conversation}
      onSelect={id=>reading.open({kind:'chat',id})} onReveal={id=>reading.open({kind:'comments',id,reveal:true})}/>,reading.chatHost)}
    {open && !reading.writing && reading.commentHost && <NoteCommentLinks panel={reading.commentHost} sheet={sheet} pins={pins} activeId={activeId}/>}
    {open && reading.commentHost && createPortal(<><header className="qn-thread-heading">
      {reading.commentFilter==='mine'?'我的批注':reading.commentFilter==='ai'?'AI 与任务':'全部批注'} <small>{rows.length}</small>
    </header>
    {reading.commentFilter!=='mine' && renderIdeaSidebar?.(commentId,id=>reading.open({kind:'comments',id}),groupedIdeas)}
    {feedbackError && <p role="alert">{feedbackError}</p>}
    {note && <RemovedAnswers note={note} onRestore={id=>reading.open({kind:'comments',id:'answer:'+id})}/>}
    {!filtered.length && !progress && (comments.length>0 || !!reading.taskProgress) && <p className="qr-context-empty">此筛选下没有批注。</p>}
    {rows.map(({item,thread,task})=>{
      if(task) {
        const key='task:'+taskKey(item),latest=task.at(-1)!;
        const current=task.find(turn=>turn.id===activeId);
        const expanded=!!current && foldedId!==latest.id;
        const compact=task.length>1;
        const project=item.receipt && projectById.get(item.receipt.projectId);
        const followups=project && item.receipt
          ? projectSpaceTaskActivity(project,item.receipt.taskId,item.receipt.itemId).filter(event=>event.kind==='submission' && event.actor==='user')
          : [];
        return <section key={key} ref={expanded?activeCard:undefined} className="qn-question-collection" data-question-collection={key} data-comment-link={current?.id ?? latest.id} data-comment-kind="task">
          {collectionHeader('任务',noteQuoteLabel(item.quote || item.title),task.length,expanded,latest.id)}
          {expanded && compact && current && turnPicker(task,current)}
          {expanded && <div className="qn-question-turns">{task.map((turn,index)=>{
            if(compact && turn!==current)return null;
            const previous=task[index-1];
            const prompts=previous ? followups.filter(event=>event.at>previous.at && event.at<=turn.at) : [];
            return renderTurn(turn,true,undefined,true,index===task.length-1,prompts.map(event=>event.body ?? '').filter(Boolean));
          })}</div>}
        </section>;
      }
      const grouped=thread && (thread.turns.length>1 || !!thread.ideaId);
      if(!thread || !grouped)return renderTurn(item,item.id===activeId,item.answer);
      const ownTurn=thread.turns.some(answer=>'answer:'+answer.id===activeId);
      const selectedIdea=!!thread.ideaId && commentId==='idea:'+thread.ideaId;
      const latest=thread.turns.at(-1)!;
      const expanded=(ownTurn || selectedIdea) && foldedId!=='answer:'+latest.id;
      const focus=byAnswer.get(thread.turns.find(answer=>'answer:'+answer.id===activeId)?.id??latest.id)!;
      const compact=!thread.ideaId&&thread.turns.length>1;
      const ideaTitle=thread.first.question.split('\n')[0];
      return <section key={thread.key} ref={expanded?activeCard:undefined} className="qn-question-collection" data-question-collection={thread.key} data-comment-link={ownTurn ? activeId : 'answer:'+latest.id} data-comment-kind={thread.ideaId?'idea':'question'}>
        {collectionHeader(thread.ideaId?'想法':'提问',ideaTitle,thread.turns.length,expanded,'answer:'+latest.id)}
        {expanded && thread.ideaId && renderIdeaSidebar?.(thread.key,id=>reading.open({kind:'comments',id}),groupedIdeas,thread.ideaId)}
        {expanded && compact && turnPicker(thread.turns.map(answer=>byAnswer.get(answer.id)!),focus)}
        {expanded && <div className="qn-question-turns">{thread.turns.map(answer=>{
          if(compact && focus.answer?.id!==answer.id)return null;
          const turn=byAnswer.get(answer.id)!;
          return renderTurn(turn,true,answer.id===latest.id?latest:undefined,true);
        })}</div>}
      </section>;
    })}
    {progress}</>,reading.commentHost)}
  </>;

  function turnPicker(turns:Comment[],current:Comment){
    const index=turns.indexOf(current);
    return <nav className="qn-turn-picker" aria-label="切换对话轮次">
      <label><select aria-label="选择历史回复" value={current.id} onChange={e=>activate(e.target.value,e.currentTarget)}>
        {turns.map((turn,n)=><option key={turn.id} value={turn.id}>
          {n===turns.length-1?'最新回复':'第 '+(n+1)+' 轮'}{unread.has(turn.id) && current.id!==turn.id?' · 未读':''}　{new Date(turn.at).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})}
        </option>)}
      </select><Icon name="chevron-down" size={13}/></label>
      <button type="button" aria-label="上一轮" disabled={!index} onClick={e=>activate(turns[index-1].id,e.currentTarget)}><Icon name="chevron-left" size={14}/></button>
      <span>{index+1} / {turns.length}</span>
      <button type="button" aria-label="下一轮" disabled={index===turns.length-1} onClick={e=>activate(turns[index+1].id,e.currentTarget)}><Icon name="chevron-right" size={14}/></button>
      {index<turns.length-1 && <button type="button" onClick={e=>activate(turns.at(-1)!.id,e.currentTarget)}>回到最新</button>}
    </nav>;
  }
  function collectionHeader(tag:string,title:string,count:number,expanded:boolean,latestId:string) {
    return <button type="button" className="qn-question-summary" aria-expanded={expanded} onClick={event=>{
      if(expanded)setFold({target:reading.commentTarget,latestId});
      else reading.open({kind:'comments',id:latestId},event.currentTarget);
    }}>
      <span className="qn-idea-kind">{tag}</span>
      <strong>{title}</strong><small>{count} 轮</small>
      <Icon name="chevron-down" size={15}/>
    </button>;
  }

  function renderTurn(item:Comment,current:boolean,_tail?:NoteExpansion,grouped=false,showTaskComposer=true,prompts:string[] = []) {
      const activeTurn=item.id===activeId;
      const kind=commentKind(item);
      const available=!!item.selection && locateRevisionQuote(body,item.selection)!==undefined;
      const title=noteQuoteLabel(grouped || item.answer?.sourceIdeaId ? item.title : item.quote || item.title);
      const canToggle=revisionEdit.active && revisionEdit.commentId===item.id;
      const project=item.receipt && projectById.get(item.receipt.projectId);
      const reply=item.receipt?.replyTurn && project ? confirmableNoteReply(project,item.receipt) : undefined;
      const replyStatus=item.receipt && noteReplyStatus(item.receipt,reply);
      const inputs=item.answer?.ideaInputs ?? ideaRuns?.find(run=>run.projectId===item.receipt?.projectId && run.taskId===item.receipt?.taskId)?.inputs;
      const detailLabel=item.answer?'回答详情':'查看任务详情';
      const highlights=current&&!item.manual?replyHighlights(item.text):[];
      return <article key={item.id} ref={activeTurn && !grouped?activeCard:undefined} className={grouped?'qn-question-turn':'qn-comment-card'} data-result-kind={item.receipt?'task':item.answer?'answer':undefined} data-comment-id={item.id} data-comment-link={grouped?undefined:item.id} data-comment-kind={kind} data-active={activeTurn} data-author={item.manual?'mine':'ai'}>
        {prompts.map((prompt,index)=><p className="qn-question-prompt" key={index}>{prompt}</p>)}
        <header className="qn-comment-meta">
          <strong className="qn-comment-author">{item.manual?<><i>我</i>我的批注</>:<>{item.answer ? <QuestionAgent compact historical fallback={noteCommentIcon(kind)} connection={item.answer.agentConnectionId} size={20}/> : <TaskOwnerMark snapshot={project} task={item.receipt&&project?.tasks[item.receipt.taskId]} size={18}/>}<span className="qn-idea-kind">{item.answer?.sourceIdeaId?'想法':item.answer?'提问':'任务'}</span></>}</strong>
          {unread.has(item.id) && <button type="button" className="qn-receipt-new" onClick={event=>activate(item.id,event.currentTarget)}>未读</button>}
          <time dateTime={item.at}>{new Date(item.at).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})}</time>
          {item.adopted && <small>已采纳</small>}
          {current && showTaskComposer && replyStatus==='待确认' && reply && item.receipt && project
            ? <TaskReplyActions project={project} taskId={item.receipt.taskId} itemId={item.receipt.itemId} reply={reply} surface="comment"/>
            : replyStatus && !(grouped && replyStatus==='历史回复') && <span className="qnr-badge-state" data-state={replyStatus}>{replyStatus==='已确认'?'已确认回复':replyStatus}</span>}
          {!item.manual && <div className="qn-comment-tools">
            {item.answer && <>
              <AnswerDelete noteId={noteId} answer={item.answer}/>
              <AnswerBookmark answerId={item.answer.id} text={item.text} compact/>
            </>}
            <NoteAnswerCopyButton answer={item.text} iconOnly/>
            <button type="button" className="qn-comment-tool" title={detailLabel} aria-label={detailLabel} onClick={event=>{
              if (item.answer) onOpenAnswer(item.answer.id);
              else if (item.receipt) reading.open({kind:'messages',receiptIds:[item.receipt.id]},event.currentTarget);
            }}><Icon name="expand" size={16}/></button>
          </div>}
        </header>
        {(!grouped || !item.receipt || title!==noteQuoteLabel(item.quote || item.title)) && <blockquote className="qn-comment-quote">
          <button type="button" className="qn-comment-head" aria-expanded={current} aria-label={'查看批注 '+item.title}
            onClick={event=>activate(item.id,event.currentTarget)}>{title}</button>
        </blockquote>}
        {!current && item.manual && <p className="qn-manual-comment"><Icon name="message" size={15}/>{item.text}</p>}
        {current && <HtmlAnnotationScope scope={item.answer ? answerAnnotationScope(noteId,item.answer.id) :
          item.receipt && project && !project.tasks[item.receipt.taskId]?.manualClosure ? receiptAnnotationScope(item.receipt) : undefined}
          source={item.receipt?.replyTurn ?? (item.receipt?.entry?.sessionId ? {sessionId:item.receipt.entry.sessionId,runId:item.receipt.entry.runId}:undefined)}>
          {!item.manual && <hr className="qn-comment-divider"/>}
          {!item.manual && noteQuoteLabel(item.title)!==title && !(item.receipt && /(?:…|\.{3})$/.test(item.title) &&
            title.startsWith(item.title.replace(/(?:…|\.{3})$/,'').trimEnd())) && <h3>{noteQuoteLabel(item.title)}</h3>}
          {!!inputs?.length && <details className="qn-idea-actions"><summary>本次引用的结论</summary><ul>{inputs.map(input=><li key={input.version}>{input.text}</li>)}</ul></details>}
          <div className="qn-comment-body" ref={activeTurn?content:undefined}>
            {item.manual?<p className="qn-manual-comment"><Icon name="message" size={15}/>{item.text}</p>:
              <>{item.answer?.sourceIdeaId?<NoteAnswerBody full text={item.text} noteId={noteId} files={note?.attachments} expansion={item.answer} library={library} imageUrls={imageUrls}/>:highlights.length>0&&<ul className="qn-key-points" aria-label="回复重点">{highlights.map((text,index)=><li key={index}>{text}</li>)}</ul>}
              </>}
          </div>
          {!item.manual&&<div className="qn-key-actions">
                  {!item.answer?.sourceIdeaId&&available&&<button type="button" onClick={event=>reading.open({kind:'comments',id:item.id,reveal:true},event.currentTarget)}>
                    <Icon name="bookmark" size={14}/>在正文查看</button>}
                  <button type="button" onClick={event=>reading.open({kind:'chat',id:item.id},event.currentTarget)}>
                    <Icon name="message" size={14}/>继续对话</button>
          </div>}
          {!item.manual && !available && !item.adopted && <p className="qn-comment-status">原选段已更改</p>}
          {canToggle && <div className="qn-comment-status"><button type="button" onClick={()=>void revisionEdit.toggle()}>{revisionEdit.undone?'重做替换':'撤销替换'}</button>{revisionEdit.issue && <span role="alert">{revisionEdit.issue}</span>}</div>}
          {!item.manual && <div className="qn-comment-footer">
            <div className="qn-comment-feedback">
              <button type="button" aria-label="有帮助" aria-pressed={note?.commentFeedback?.[item.id]==='up'} onClick={()=>void setFeedback(item.id,'up')}><Icon name="thumb-up" size={16}/></button>
              <button type="button" aria-label="无帮助" aria-pressed={note?.commentFeedback?.[item.id]==='down'} onClick={()=>void setFeedback(item.id,'down')}><Icon name="thumb-down" size={16}/></button>
            </div>
          </div>}
          {!item.manual && activeTurn && available && !item.adopted && <NoteRevisionActions key={item.id} selectionFirst content={content} markdown={item.text}
            target={{selection:item.selection!,apply:(selection,replacement)=>revisionEdit.apply(selection,replacement,{commentId:item.id})}}/>}
        </HtmlAnnotationScope>}
      </article>;
  }
}
