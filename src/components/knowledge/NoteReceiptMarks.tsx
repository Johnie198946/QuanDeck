import {noteQuestionThreads} from '../../data/noteQuestionThreads';
import {HtmlAnnotationScope,receiptAnnotationScope} from '../runtime/HtmlAnnotationContext';
import { buildProjectBranches } from '../../data/projections/projectBranches';
import { previewAnswerSelection } from '../../../ui/workbench/answerAnchor';
import { locateRevisionQuote } from '../../data/noteRevision';
import { NoteCommentTrack, type CommentConversation } from './NoteCommentTrack';
import type { useNoteRevisionEdit } from './useNoteRevisionEdit';
import type { NoteRevisionTarget } from './NoteRevisionActions';
import { locateSelection, type KnowledgeLibrary, type NoteExpansion, type NoteSelection } from '../../data/knowledgeNotes';
import { writerLines } from './noteEditorLines';
import { placeTrayAfterLine, removeTrayHost } from './noteTrayPlacement';
import { NoteResultTray } from './NoteResultTray';
import { useReadingDetail } from '../../../ui/workbench/ReadingDetailContext';
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import type { Snapshot } from '../../data/types';
import { NoteReceiptDetails } from './NoteReceiptDetails';
import { noteTaskProgress } from './NoteTaskProgress';
import { ActiveProgress } from '../ui/ActiveProgress';
import { createPortal } from 'react-dom';
import {ReadingAnswerMessage} from '../../../ui/workbench/ReadingUpdateEntry';
import { isCommentReceipt, isUnreadReceipt, receiptSelection, unreadReceiptCount, type NoteReceipt, type ReceiptAnchor } from '../../data/noteReceipts';
import { mutateKnowledge } from '../../data/knowledgeStore';
import { resolveNoteRange } from './noteSelectionRange';
import { Icon } from '../ui/Icon';
import './note-receipts.css';

export type OpenNoteReceipt = (row:Pick<NoteReceipt,'projectId'|'taskId'|'itemId'|'resultId'|'attentionId'|'entry'> & {openGroup?:boolean;originNoteId?:string}) => void;
interface Props {
  projects: Snapshot[];
  sheet: RefObject<HTMLElement | null>;
  body: string;
  indexed: boolean;
  noteId: string;
  anchors?: ReceiptAnchor[];
  answers:NoteExpansion[];
  library:KnowledgeLibrary;
  imageUrls:ReadonlyMap<string,string>;
  revisionEdit:ReturnType<typeof useNoteRevisionEdit>;
  onOpenAnswer:(id:string)=>void;
  conversation?:CommentConversation;
  ideaRuns?: import('../../data/noteIdeaFlow').IdeaTaskRun[];
  renderIdeaSidebar?:React.ComponentProps<typeof NoteCommentTrack>['renderIdeaSidebar'];
  read?: string[];
  onOpen: OpenNoteReceipt;
}
interface AnswerAnchor { answer:NoteExpansion; selection:NoteSelection }
interface LineEntries { anchors:ReceiptAnchor[]; answers:AnswerAnchor[] }
interface Tray extends LineEntries { host:HTMLElement; key:string }
const noAnchors:ReceiptAnchor[]=[];
interface Pin { x:number; y:number; anchors:ReceiptAnchor[]; result?:boolean }

function uniqueReceipts(anchors: ReceiptAnchor[]) {
  return Array.from(new Map(anchors.flatMap(anchor => anchor.receipts.map(row => [row.id,row] as const))).values())
    .sort((a,b)=>b.at.localeCompare(a.at) || a.id.localeCompare(b.id));
}

// Keep the user's place in the note until they explicitly follow a new reply.
function LatestReplyJump({host,row}:{host:HTMLElement;row:NoteReceipt}) {
  const scroller=host.closest<HTMLElement>('.qr-reading-main');
  const [direction,setDirection]=useState<'up'|'down'>();
  const target=()=>host.querySelector<HTMLButtonElement>('.qnr-record[data-latest] .qnr-record-head');
  useEffect(()=>{
    const head=target();
    if(!head || !scroller)return;
    const observer=new IntersectionObserver(([entry])=>{
      setDirection(entry.intersectionRatio>=.5 ? undefined :
        entry.boundingClientRect.top<scroller.getBoundingClientRect().top ? 'up' : 'down');
    },{root:scroller,threshold:.5});
    observer.observe(head);
    return ()=>observer.disconnect();
  },[host,scroller,row.id]);
  if(!scroller || !direction)return null;
  return createPortal(<div className="qnr-latest-jump">
    <button type="button" title={row.title} data-direction={direction} onClick={()=>{
      const head=target();
      head?.scrollIntoView({block:'center',inline:'nearest'});
      head?.focus({preventScroll:true});
    }}>
      <Icon name="message" size={14}/>最新{row.kind}
      <time dateTime={row.at}>{new Date(row.at).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'})}</time>
      <Icon name="chevron-down" size={14}/>
    </button>
  </div>,scroller);
}

function InlineTaskReceipts({anchors, projects, includeDeliveries, latestId, read, onRead, onOpen}:{
  latestId?:string;
  anchors:ReceiptAnchor[]; projects:Snapshot[]; includeDeliveries:boolean; read?:string[];
  onRead:(id:string)=>void; onOpen:OpenNoteReceipt;
}) {
  const [open,setOpen]=useState<{id:string;latest?:string}>();
  const [history,setHistory]=useState<Record<string,string|undefined>>({});
  const group=useRef<HTMLElement>(null);
  const follow=useRef<'scroll'|'focus'|undefined>(undefined);
  const reading=useReadingDetail();
  const records=uniqueReceipts(anchors).reverse();
  const primary=reading&&latestId?records.find(row=>row.id===latestId):undefined;
  const expanded=open?.id??(primary&&(primary.text.length>72||primary.travelCards?.length||primary.kind==='成果')?primary.id:undefined);
  const current=records.find(row=>row.id===expanded);
  const newest=current?.kind==='回复' ? records.filter(row=>row.kind==='回复' &&
    row.projectId===current.projectId && row.taskId===current.taskId).at(-1) : undefined;

  const target=reading?.commentTarget;
  useLayoutEffect(()=>{
    if(!target?.reveal)return;
    const row=records.find(receipt=>'receipt:'+receipt.id===target.id);
    if(!row || (!includeDeliveries && row.kind==='成果' && row.entry))return;
    const latest=records.filter(item=>item.kind==='回复' && item.projectId===row.projectId && item.taskId===row.taskId).at(-1);
    follow.current='focus';
    setOpen({id:row.id,latest:latest?.id});
  },[target]);
  // Follow a new turn only when the user was reading this task in the viewport.
  // Reopening an older turn explicitly is stable until the next reply arrives.
  useLayoutEffect(()=>{
    // Remember the visible turn so a later arrival cannot steal a typing caret.
    if(!open&&expanded&&newest){setOpen({id:expanded,latest:newest.id});return;}
    if(!follow.current && (!open || !newest || newest.id===open.latest))return;
    const card=group.current?.querySelector<HTMLElement>('.qnr-record[data-expanded=true]');
    const scroller=card?.closest<HTMLElement>('.qr-reading-main');
    const bounds=card?.getBoundingClientRect(), view=scroller?.getBoundingClientRect();
    if(newest && newest.id!==open?.latest) {
      const editing=document.activeElement?.matches('textarea,input,[contenteditable=true]');
      const visible=bounds && view && bounds.bottom>view.top && bounds.top<view.bottom;
      if(!visible || editing || !window.getSelection()?.isCollapsed) {setOpen({id:''});return;}
      follow.current=card?.contains(document.activeElement)?'focus':'scroll';
      setOpen({id:newest.id,latest:newest.id});
      if(reading?.commentsActive && !reading.current && reading.commentTarget?.id==='receipt:'+expanded)
        reading.open({kind:'comments',id:'receipt:'+newest.id});
      return;
    }
    if(!follow.current)return;
    const focus=follow.current==='focus';
    follow.current=undefined;
    if(!card || !scroller || !bounds || !view)return;
    if(bounds.top<view.top || bounds.top>view.top+view.height/2)
      scroller.scrollTop+=bounds.top-view.top-48;
    if(focus)card.querySelector<HTMLButtonElement>('.qnr-record-head')?.focus({preventScroll:true});
  },[newest?.id,open]);
  const activity=anchors.length && records.some(row=>row.kind==='回复')
    ? noteTaskProgress(anchors[0].noteId,anchors,projects).reverse() : [];
  const tasks=new Map<string,{projectId:string;taskId:string;title:string;received:boolean}>();
  for(const anchor of anchors) {
    for(const source of anchor.sources ?? []) {
      const key=JSON.stringify([source.projectId,source.taskId]);
      const prior=tasks.get(key);
      tasks.set(key,{...source,received:source.received && (prior?.received ?? true)});
    }
  }
  // One note selection can start a complete project. Show one link for its
  // pending work, keeping each actual answer and delivery individually addressable.
  const plans=new Map<string,{project:Snapshot;ids:string[];groups:Set<string>}>();
  for(const [key,task] of tasks){
    const project=projects.find(p=>p.project.id===task.projectId);
    const group=project?.tasks[task.taskId]?.subprojectId;
    if(!project || !group || project.collaboration?.tasks[task.taskId]?.archived)continue;
    const plan=plans.get(task.projectId)??{project,ids:[] as string[],groups:new Set<string>()};
    plan.ids.push(task.taskId);
    plan.groups.add(group);
    plans.set(task.projectId,plan);
    if(!records.some(row=>row.projectId===task.projectId && row.taskId===task.taskId))tasks.delete(key);
  }
  return <>{[...plans].map(([projectId,plan])=>
    <section key={projectId} className="qnr-inline-receipt">
      <button type="button" className="qnr-plan-link" onClick={()=>onOpen({projectId,taskId:plan.ids[0],openGroup:true})}>
        <Icon name="inbox" size={14}/><strong>{plan.project.project.name}</strong>
        <span>{plan.groups.size} 个子项目 · {plan.ids.length} 项任务</span><Icon name="chevron-right" size={13}/>
      </button>
    </section>
  )}{[...tasks].map(([key,task])=>{
    const project=projects.find(p=>p.project.id===task.projectId);
    const rows=records.filter(row=>row.projectId===task.projectId && row.taskId===task.taskId &&
      (includeDeliveries || row.kind!=='成果' || !row.entry));
    const replies=rows.filter(row=>row.kind==='回复');
    const live=replies.length ? activity.find(run=>run.project===project && run.taskId===task.taskId) : undefined;
    const older=replies.slice(0,-1);
    const latest=replies.at(-1)?.id;
    const showHistory=(!!latest && history[key]===latest) || older.some(row=>row.id===expanded);
    const visible=showHistory ? rows : rows.filter(row=>row.kind!=='回复' || row===replies.at(-1));
    const unread=older.filter(row=>isUnreadReceipt(row,read)).length;
    return <section key={key} ref={current && rows.includes(current)?group:undefined} className="qnr-inline-receipt" aria-label={'任务回执 · '+task.title}>
      {(live || !task.received || !replies.length || older.length>0) && <header>
        {live ? <span className="qnr-live">
          {live.pending ? live.progress.label : <ActiveProgress name={task.title}
            value={live.progress.value} total={live.progress.total} text={live.progress.label}/>}
        </span> : (!task.received || !replies.length) && <span className="qnr-input-state"><Icon name={task.received?'check':'inbox'} size={13}/>
          {task.received?'Agent 已接收任务信息':'已发到帮你管'}</span>}
        {!!older.length && <button type="button" className="qnr-history" aria-expanded={showHistory} onClick={()=>{
          if(older.some(row=>row.id===expanded))setOpen({id:latest||'',latest});
          setHistory(prev=>({...prev,[key]:showHistory?undefined:latest}));
        }}>
          <Icon name={showHistory?'chevron-down':'chevron-right'} size={13}/>历史回复 {older.length}
          {!!unread && <span> · {unread} 未读</span>}
        </button>}
      </header>}
      {!!visible.length && <ul className="qnr-records">{visible.map(row=>
        <HtmlAnnotationScope key={row.id} scope={reading && isCommentReceipt(row) && project && !project.tasks[row.taskId]?.manualClosure ? receiptAnnotationScope(row) : undefined}
          onAdd={()=>reading?.open({kind:'chat',id:'receipt:'+row.id})}><NoteReceiptDetails row={row} project={project} message
          inline={row.id===latestId?'latest':'normal'} previous={!!live && row.id===latest} expanded={expanded===row.id}
          unread={isUnreadReceipt(row,read)} onOpen={onOpen}
          onComment={reading&&isCommentReceipt(row)?trigger=>reading.open({kind:'chat',id:'receipt:'+row.id},trigger):undefined}
          onSelect={()=>{
            if(isUnreadReceipt(row,read))onRead(row.id);
            if(expanded===row.id){setOpen({id:''});return;}
            setOpen({id:row.id,latest});
            if(reading?.commentsActive && isCommentReceipt(row))reading.open({kind:'comments',id:'receipt:'+row.id});
          }}/></HtmlAnnotationScope>
      )}</ul>}
    </section>;
  })}</>;
}

export function NoteReceiptMarks({projects,sheet,body,indexed,noteId,anchors=noAnchors,answers,library,imageUrls,revisionEdit,onOpenAnswer,conversation,read,onOpen,renderIdeaSidebar,ideaRuns}:Props) {
  const reading = useReadingDetail();
  const hasCommentDrawer=!!reading;
  const applied=library.notes.find(note=>note.id===noteId)?.commentEdits;
  const [expandedAnswer,setExpandedAnswer]=useState<string>();
  const answerTarget=reading?.commentTarget;
  useLayoutEffect(()=>{
    if(answerTarget?.reveal&&answerTarget.id.startsWith('answer:'))setExpandedAnswer(answerTarget.id.slice(7));
  },[answerTarget]);
  const applyRevision:NoteRevisionTarget['apply']=revisionEdit.apply;
  const [pins,setPins]=useState<Pin[]>([]);
  const [trays,setTrays]=useState<Tray[]>([]);
  const [detached,setDetached]=useState<ReceiptAnchor[]>([]);
  const [opened,setOpened]=useState<string[]>();
  const [selectedId,setSelectedId]=useState<string | null>(null);
  const [error,setError]=useState('');
  const dialog=useRef<HTMLDialogElement>(null);
  const trayHosts=useRef(new Map<string,HTMLElement>());
  useLayoutEffect(()=>{
    const hosts=trayHosts.current;
    return ()=>{
      for(const host of hosts.values())removeTrayHost(host);
      hosts.clear();
    };
  },[noteId]);
  useEffect(()=>{
    // Keep the current cards mounted while the parser catches up to typing.
    if (!indexed) return;
    const root=sheet.current, editor=root?.querySelector<HTMLElement>('.qd-writer-content'), seed=root?.querySelector<HTMLElement>('[data-note-source]');
    if (!root || !editor || !seed) return;
    let frame=0;
    const tone='qd-returned-passage';
    const emphasized=new Set<HTMLElement>();
    const hosts=trayHosts.current;
    function clearEmphasis(){for(const node of emphasized) delete node.dataset.receiptAcknowledged;emphasized.clear();}
    function position() {
      clearEmphasis();
      const layer=root!.getBoundingClientRect(), scale=layer.height / root!.offsetHeight || 1;
      const ranges:Range[]=[], points:Pin[]=[], lost:ReceiptAnchor[]=[];
      const grouped=new Map<number,LineEntries>();
      function entries(line:number) {
        const group=grouped.get(line);
        if(group) return group;
        const next:LineEntries={anchors:[],answers:[]};
        grouped.set(line,next);
        return next;
      }
      const lines=new Map(writerLines(editor!,seed!,body).map(line=>[line.lineIndex,line]));
      function endingLine(selection:NoteSelection | undefined, locate=locateRevisionQuote) {
        const at=selection && locate(body,selection);
        if(at===undefined || !selection)return;
        const last=body.slice(0,at+selection.quote.trimEnd().length).split('\n').length-1;
        const first=last-selection.quote.trimEnd().split('\n').length+1;
        // A selection can include a fenced block's closing delimiter or a table divider.
        for(let line=last;line>=first;line--)if(lines.has(line))return lines.get(line);
      }
      const groups=hasCommentDrawer?noteQuestionThreads(answers):answers.map(answer=>({first:answer,turns:[answer]}));
      for(const group of groups) {
        const answer=group.turns.find(a=>a.id===expandedAnswer)??group.turns.at(-1)!;
        if(answer.sourceIdeaId || !answer.answer.trim()) continue;
        // Once written into the note, the reply remains available via its
        // margin pin and history. Do not repeat its preview in the prose.
        if(hasCommentDrawer && (answer.insertedIntoBodyAt || applied?.['answer:'+answer.id]))continue;
        const selection=previewAnswerSelection(body,group.first);
        const line=endingLine(selection);
        if(!selection || !line) continue;
        entries(line.lineIndex).answers.push({answer,selection});
        const range=resolveNoteRange(editor!,seed!,body,selection);
        if(range)ranges.push(range);
      }
      for (const anchor of anchors) {
        const selection=receiptSelection(anchor,body);
        const lineAnchor=endingLine(selection,locateSelection);
        const range=selection && (resolveNoteRange(editor!,seed!,body,selection) ?? lineAnchor?.range);
        if(lineAnchor && (anchor.sources?.length || (!hasCommentDrawer && anchor.receipts.some(row=>row.kind==='成果' && row.entry)))) {
          entries(lineAnchor.lineIndex).anchors.push(anchor);
        }
        if (!hasCommentDrawer && range && anchor.acknowledged) {
          for(const edge of [range.startContainer,range.endContainer]) {
            const line=edge.parentElement?.closest<HTMLElement>('p,li,h1,h2,h3,blockquote');
            if(line && editor!.contains(line)) {line.dataset.receiptAcknowledged='true';emphasized.add(line);}
          }
        }
        // The inline receipt owns the linked task. Keep existing shortcuts for formal results.
        if(lineAnchor && anchor.sources?.length && !anchor.receipts.some(row=>row.kind==='成果' && row.entry)) {
          if(range) ranges.push(range);
          continue;
        }
        const resultPin=!!anchor.selection && anchor.receipts.some(row=>row.kind==='成果' && row.entry);
        if(lineAnchor && !resultPin && hasCommentDrawer && anchor.receipts.some(row=>row.kind==='成果' && row.entry))continue;
        const rect=range && Array.from(range.getClientRects()).filter(box=>box.height && box.width).at(-1);
        if (!range || !rect) {lost.push(anchor);continue;}
        ranges.push(range);
        const y=((rect.top+rect.bottom)/2-layer.top)/scale-root!.clientTop;
        if(resultPin) {
          const x=Math.min(root!.clientWidth-22,(rect.right-layer.left)/scale+2);
          const existing=points.find(point=>point.result && Math.abs(point.y-y)<4 && Math.abs(point.x-x)<4);
          if(existing)existing.anchors.push(anchor);
          else points.push({x,y,anchors:[anchor],result:true});
          continue;
        }
        const line=range.cloneRange();
        const paragraph=range.endContainer.parentElement?.closest('p,li,h1,h2,h3,div');
        if(paragraph)line.selectNodeContents(paragraph);
        const right=Array.from(line.getClientRects()).reduce((edge,box)=>
          box.top<rect.bottom && box.bottom>rect.top ? Math.max(edge,box.right) : edge,rect.right);
        const x=Math.min(root!.clientWidth-88,(right-layer.left)/scale+5);
        // Two selections can finish on the same screen row. One capsule opens both.
        const existing=points.find(point=>!point.result && Math.abs(point.y-y)<19);
        if(existing){existing.anchors.push(anchor);existing.x=Math.max(existing.x,x);}
        else points.push({x,y,anchors:[anchor]});
      }
      // The reading layout already highlights short selections in NoteCommentTrack.
      if(!hasCommentDrawer && typeof Highlight==='function') CSS.highlights.set(tone,new Highlight(...ranges));
      const nextTrays:Tray[]=[];
      for(const [line,group] of grouped) {
        const key=group.anchors[0]?.key ?? 'answer:'+group.answers[0].answer.id;
        let host=hosts.get(key);
        if(!host) {
          host=document.createElement('span');
          host.dataset.noteResultTray='';
          host.contentEditable='false';
          hosts.set(key,host);
        }
        placeTrayAfterLine(lines.get(line)!.range,editor!,host);
        nextTrays.push({host,...group,key});
      }
      const activeKeys=new Set(nextTrays.map(tray=>tray.key));
      for(const [key,host] of hosts) {
        if(!activeKeys.has(key)){removeTrayHost(host);hosts.delete(key);}
      }
      setPins(points);setDetached(lost);setTrays(nextTrays);
    }
    function queue() { cancelAnimationFrame(frame);frame=requestAnimationFrame(position); }
    position();
    const resize=new ResizeObserver(queue);
    resize.observe(root);resize.observe(editor);
    const mutation=new MutationObserver(records=>{
      if(records.some(record=>!((record.target instanceof Element ? record.target : record.target.parentElement)?.closest('[data-note-result-tray]'))))queue();
    });
    mutation.observe(editor,{childList:true,characterData:true,subtree:true,attributeFilter:['style','src']});
    root.addEventListener('load',queue,true);
    return ()=>{clearEmphasis();cancelAnimationFrame(frame);resize.disconnect();mutation.disconnect();root.removeEventListener('load',queue,true);if(!hasCommentDrawer)globalThis.CSS?.highlights?.delete(tone);};
  },[anchors,answers,body,indexed,noteId,sheet,hasCommentDrawer,applied,expandedAnswer]);

  useEffect(()=>{
    if(!opened) return;
    const el=dialog.current;el?.showModal();
    return ()=>el?.close();
  },[opened]);

  const isUnread=(row:NoteReceipt)=>isUnreadReceipt(row,read);

  function reveal(group:ReceiptAnchor[], selected?:NoteReceipt) {
    setOpened(group.map(anchor=>anchor.key));
    const rows=uniqueReceipts(group);
    const first=selected ?? rows.find(isUnread) ?? rows[0];
    setSelectedId(first?.id ?? null);
    setError('');
    if(first && isUnread(first))void acknowledge([first.id]);
  }

  async function acknowledge(ids:string[]) {
    try {
      setError('');
      await mutateKnowledge(library=>{
        const note=library.notes.find(n=>n.id===noteId);
        if(note)note.readReceiptIds=[...new Set([...(note.readReceiptIds ?? []),...ids])];
      });
    }catch{setError('已读标记未保存。');}
  }

  const showResultButton = ({anchors, x, y}:Pin) => {
    const results=uniqueReceipts(anchors).filter(row=>row.kind==='成果' && row.entry);
    const unread=results.filter(isUnread);
    const next=unread[0] ?? results[0];
    return <button type="button" className="qnr-pill qnr-selection-result" style={{left:x, top:y}}
      aria-label={unread.length ? '查看任务成果，'+unread.length+'条未读' : '查看任务成果'}
      data-unread={!!unread.length} onClick={()=>{
        const project=projects.find(item=>item.project.id===next.projectId && !item.project.deletedAt);
        if(!project || !buildProjectBranches(project).some(branch=>branch.taskId===next.taskId && branch.itemId===next.itemId)) {
          reveal(anchors,next);
          return;
        }
        onOpen({...next,originNoteId:noteId});
        if(isUnread(next))void acknowledge([next.id]);
      }}>
      {unread.length || <Icon name="box" size={11}/>}
    </button>;
  };

  const showButton=(group:ReceiptAnchor[],y?:number,x?:number)=>{
    const records=uniqueReceipts(group);
    const count=unreadReceiptCount(group,read);
    const ack=group.find(anchor=>anchor.acknowledged)?.acknowledged;
    const source=group.find(anchor=>anchor.sources?.length)?.sources?.[0];
    const first=records.find(isUnread) ?? records.find(row=>row.kind==='成果') ?? records[0];
    const label=records.length ? first.kind : ack ? '已受理' : '已发送';
    return <button type="button" className="qnr-pill" data-kind={label} style={y===undefined?undefined:{top:y,left:x}} data-unread={!!count}
      aria-label={records.length ? (y===undefined?'原文位置已变化，':'')+'查看'+records.length+'条任务回执'+(count?'，'+count+'条未读':'') : (ack?'Agent 已受理':'已发到帮你管')+'，查看任务'} onClick={e=>{
      if(!records.length){const task=ack ?? source;if(task)onOpen(task);return;}
      if(!reading){reveal(group);return;}
      if(isUnread(first))void acknowledge([first.id]);
      reading.open({kind:'messages',receiptIds:[first,...records.filter(row=>row!==first)].map(r=>r.id)},e.currentTarget);
    }}>
      {ack && <span className="qnr-ack-icon" title="Agent 已受理"><Icon name="check" size={12}/></span>}
      {label!=='已受理' && <><Icon name={label==='成果'?'box':'message'} size={11}/>{label}</>}{records.length>1 && <span>{records.length}</span>}
    </button>;
  };
  const group=opened ? anchors.filter(anchor=>opened.includes(anchor.key)) : [];
  const rows=uniqueReceipts(group);
  const selected=selectedId===null ? undefined : rows.find(row=>row.id===selectedId) ?? rows[0];
  const belongsToIdea=(row:{projectId:string;taskId:string})=>ideaRuns?.some(run=>run.projectId===row.projectId && run.taskId===row.taskId);
  const inlineTrays=hasCommentDrawer && ideaRuns?.length ? trays.map(tray=>({...tray,anchors:tray.anchors.map(anchor=>({
    ...anchor,sources:anchor.sources?.filter(row=>!belongsToIdea(row)),receipts:anchor.receipts.filter(row=>!belongsToIdea(row)),
  }))})) : trays;
  const replies=uniqueReceipts(inlineTrays.flatMap(tray=>tray.anchors)).filter(row=>
    !row.silent && (row.kind==='回复' || (hasCommentDrawer && isCommentReceipt(row))));
  const latest=replies[0];
  const latestAnswer=inlineTrays.flatMap(t=>t.answers.map(a=>a.answer)).sort((a,b)=>b.at.localeCompare(a.at))[0];
  const showAnswer=expandedAnswer??(latestAnswer&&(latestAnswer.answer.length>72||latestAnswer.travelCards?.length)&&(!latest||latestAnswer.at>=latest.at)?latestAnswer.id:undefined);
  // The side pane already presents these replies. Preserve a clean writing
  // surface here. The comments tab retains the full inline history.
  const inWork=reading?.work&&!reading.writing&&
    (reading.work.back||reading.work.active&&!reading.runningTasks?.length);
  const latestTray=inWork?undefined:latest && inlineTrays.find(tray=>tray.anchors.some(anchor=>anchor.receipts.some(row=>row.id===latest.id)));
  return <>
    {latestTray && isUnread(latest) && <LatestReplyJump host={latestTray.host} row={latest}/>}
    {reading && <NoteCommentTrack sheet={sheet} indexed={indexed} body={body} noteId={noteId} answers={answers} anchors={anchors} projects={projects} imageUrls={imageUrls} library={library} revisionEdit={revisionEdit} reading={reading}
      onOpenAnswer={onOpenAnswer} conversation={conversation} renderIdeaSidebar={renderIdeaSidebar} ideaRuns={ideaRuns} onRead={id=>{if(!read?.includes(id))void acknowledge([id]);}}/>}
    {!inWork&&inlineTrays.map(({host,anchors:group,answers:questions,key})=>{
      return createPortal(<>
        {reading && questions.length>0 ? <ul className="qnr-records qnr-inline-answers">{questions.map(({answer})=>
          <ReadingAnswerMessage inline key={answer.id} answer={answer} library={library} noteId={noteId} files={library.notes.find(n=>n.id===noteId)?.attachments}
            imageUrls={imageUrls} expanded={showAnswer===answer.id} onInsert={reading.insertCommentAnswer}
            onSelect={()=>setExpandedAnswer(showAnswer===answer.id?'':answer.id)}/>
        )}</ul> : questions.map(({answer,selection})=><NoteResultTray key={answer.id} noteId={noteId} answer={answer}
          library={library} imageUrls={imageUrls} files={library.notes.find(n=>n.id===noteId)?.attachments}
          revision={{selection,apply:applyRevision}} open={()=>onOpenAnswer(answer.id)}/>)}
        <InlineTaskReceipts anchors={group} latestId={host===latestTray?.host ? latest.id : undefined}
          projects={projects} includeDeliveries={hasCommentDrawer} read={read} onRead={id=>void acknowledge([id])} onOpen={onOpen}/>
        {!hasCommentDrawer && group.map(anchor=>{
          const selection=receiptSelection(anchor,body);
          const latest=new Map<string,NoteReceipt>();
          for(const row of anchor.receipts) {
            if(row.kind!=='成果' || !row.entry)continue;
            const id=JSON.stringify([row.projectId,row.taskId,row.itemId]);
            if(!latest.has(id))latest.set(id,row);
          }
          return [...latest.values()].map(row=><NoteResultTray key={anchor.key+row.id} noteId={noteId} row={row}
            revision={selection && {selection,apply:applyRevision}} open={()=>reveal(group,row)}/>);
        })}
      </>,host,key);
    })}
    {!!pins.length && <div className="qnr-layer" aria-label="原文任务回执">{pins.map(pin=><span key={pin.anchors[0].key}>{pin.result ? showResultButton(pin) : showButton(pin.anchors,pin.y,pin.x)}</span>)}</div>}
    {!!detached.length && <div className="qnr-detached"><span>原文位置已变化</span>{showButton(detached)}</div>}
    {opened && createPortal(<dialog ref={dialog} className="qnr-dialog" aria-label="笔记任务回执" onCancel={()=>setOpened(undefined)}>
      <header className="qnr-dialog-head"><h2><Icon name="inbox" size={19}/>任务回执</h2><button data-qd-dismiss autoFocus type="button" className="qd-icon-btn" aria-label="关闭回执" onClick={()=>setOpened(undefined)}><Icon name="close" size={16}/></button></header>
      <details className="qnr-origin" open={group.some(anchor=>detached.includes(anchor)) || undefined}>
        <summary><Icon name="pencil" size={14}/>查看发出的原文</summary>
        {group.map(anchor=><blockquote key={anchor.key}>{anchor.quote}</blockquote>)}
      </details>
      <ul className="qnr-records">{rows.map(row=><NoteReceiptDetails key={row.id} row={row} expanded={row.id===selected?.id}
        project={projects.find(project=>project.project.id===row.projectId)} unread={isUnread(row)}
        onSelect={()=>{setSelectedId(row.id===selected?.id ? null : row.id);if(isUnread(row))void acknowledge([row.id]);}} onOpen={onOpen}/>)}</ul>
      {!rows.length && <p role="status">这条回执已处理。</p>}
      {error && <p role="alert">{error}<button className="qd-link" type="button" onClick={()=>selected && void acknowledge([selected.id])}>重新标为已读</button></p>}
    </dialog>,document.body)}
  </>;
}
