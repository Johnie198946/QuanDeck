import {useEffect,useId,useMemo,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {motion} from 'motion/react';
import {HomeTaskCheck,useCompletionOrder} from '../../src/components/homepage/HomeTaskCheck';
import {statusTone} from '../../src/components/homepage/statusTone';
import '../../src/components/homepage/agenda-entry.css';
import {ScheduleOutcomeDialog} from '../../src/components/homepage/ScheduleOutcomeDialog';
import {ScheduleProgressLog} from '../../src/components/homepage/ScheduleProgressLog';
import {DialogCloseButton,ModalDialog} from '../../src/components/ui/ModalDialog';
import {Icon} from '../../src/components/ui/Icon';
import {recordProgress} from '../../src/data/progressCommands';
import {progressOccurrences,whenLabel,type ProgressSlot} from '../../src/data/projections/progressTargets';
import {useWorkdeck} from '../../src/state/WorkdeckContext';
import {ProgressDialog} from './ProjectProgress';
import {makeSelection,type KnowledgeNote,type NoteSelection} from '../../src/data/knowledgeNotes';
import {noteDueLabel,type NoteTodo} from '../../src/data/noteTodos';
import {TaskParallelEntry} from '../../src/components/projects/TaskParallelEntry';
import type {OpenNoteReceipt} from '../../src/components/knowledge/NoteReceiptMarks';
import {agendaStatus,compareAgendaRows} from '../../src/data/agendaSchedule';
import {scheduleFollowUps} from '../../src/data/projections/taskSchedule';
import {scheduleNoteDate,type NoteWorkGroup} from '../../src/data/projections/noteWork';
import {resultExcerpt} from '../../src/data/resultExcerpt';
import type {Snapshot} from '../../src/data/types';

export type AgendaActions={
  onEdit:(id:string)=>void;
  onComplete:(id:string,completed:boolean)=>void;
  linked:(id:string)=>boolean;
};

type Props=AgendaActions & {
  targetTodo?:string;groups:NoteWorkGroup[];onOpen:OpenNoteReceipt;
  note:KnowledgeNote;body:string;todos:NoteTodo[];projects:Snapshot[];
  onRecall:(selection:NoteSelection)=>void;prepare:()=>Promise<unknown>;collapse:boolean;
};

export function NoteWorkAgenda({targetTodo,groups,onOpen,note,body,todos,projects,linked,onRecall,onEdit,onComplete,prepare,collapse}:Props){
  const timeId=useId();
  const [hiding,toggleDone]=useState(collapse&&!targetTodo);
  const focused=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    if(!targetTodo)return;
    toggleDone(false);
    const frame=requestAnimationFrame(()=>focused.current?.scrollIntoView({block:'nearest'}));
    return ()=>cancelAnimationFrame(frame);
  },[targetTodo]);
  const [justFinished,keepVisible]=useState('');
  const {api}=useWorkdeck();
  const rows=useMemo(()=>new Map(progressOccurrences(projects,[note])
    .filter(o=>o.slot.noteId===note.id).map(o=>[o.slot.todoId!,o])),[note,projects]);
  const [chosen,choose]=useState<{id:string;completed?:string;slot:ProgressSlot;movedTo?:number}>();
  const [error,fail]=useState('');
  const [busy,wait]=useState(false);
  const completed=todos.filter(todo=>todo.completedAt).length;
  const day=scheduleNoteDate(note.id);
  const lines=body.split('\n');
  const items=todos.map(todo=>({
    key:todo.id,done:!!todo.completedAt,todo,
    at:Date.parse(todo.dueAt),finishedAt:Date.parse(todo.completedAt||todo.dueAt),
    action:{toggle:()=>{
      keepVisible(todo.completedAt?'':todo.id);
      onComplete(todo.id,!todo.completedAt);
    }},
  })).sort((a,b)=>compareAgendaRows(a,b)||a.at-b.at);
  const {visible,rowMotion}=useCompletionOrder(items,note.id+':'+hiding,
    item=>!hiding||!item.done||item.key===justFinished);
  // Project-backed schedules write through their tasks. A follow-up must
  // keep its own receipt flow, even when the original reminder is checked.
  const independent=(todo:NoteTodo)=>!linked(todo.id)&&!todo.follows&&(!todo.followup||!!todo.followup.receivedAt);
  const target=todos.find(todo=>todo.id===chosen?.id&&todo.completedAt===chosen.completed);
  const current=target&&rows.get(target.id);
  // Only accept a new time confirmed in this editor. A different owner or an
  // external edit still has to pass the original slot checks when saving.
  const slot=chosen?.movedTo&&current?.slot.at===chosen.movedTo?
    {...chosen.slot,at:chosen.movedTo,dayEnd:current.slot.dayEnd}:chosen?.slot;
  const close=()=>choose(undefined);
  async function open(todo:NoteTodo){
    if(busy)return;
    wait(true);fail('');
    try{
      const slot=rows.get(todo.id)?.slot;
      if(!slot)throw Error('日程归属有变化，请重新打开。');
      if(!await prepare())throw Error('请先保存笔记。');
      choose({id:todo.id,completed:todo.completedAt,slot});
    }catch(reason){fail(reason instanceof Error?reason.message:'日程已变化，请重试。');}
    finally{wait(false);}
  }
  return <section aria-label="本篇日程" className="qn-agenda">
      <div className="qn-work-heading"><h3>日程
        <small>已完成 {completed}/{todos.length}</small>
        <span className="qn-agenda-progress" aria-hidden="true"><span style={{transform:'scaleX('+completed/todos.length+')'}}/></span>
      </h3>
        {completed>0&&<button type="button" aria-pressed={hiding} onClick={()=>{keepVisible('');toggleDone(!hiding);}}>{hiding?'显示已完成':'隐藏已完成'}<Icon name={hiding?'chevron-right':'chevron-down'} size={13}/></button>}
      </div>
      {visible.map((item,index)=>{
        const {todo,done}=item;
        const {time,date}=noteDueLabel(todo);
        const label=todo.scheduleTitle||todo.text;
        const line=lines[todo.lineIndex];
        const occurrence=rows.get(todo.id);
        const owner=occurrence?.entry.linkedTask;
        const project=owner&&projects.find(p=>p.project.id===owner.project);
        const task=project&&owner&&project.tasks[owner.task];
        const row=owner&&groups.find(g=>g.snapshot.project.id===owner.project)?.rows.find(r=>r.taskId===owner.task);
        const last=occurrence?.entry.progress?.filter(p=>!p.source||p.source==='progress').at(-1)??todo.progress?.at(-1);
        const summary=todo.outcome?.text||last?.text;
        const reply=row?.material?.text??occurrence?.entry.progress?.filter(p=>p.source==='reply').at(-1)?.text;
        const openTask=(taskId:string)=>owner&&onOpen({projectId:owner.project,taskId,originNoteId:note.id});
        const action=todo.completedAt&&independent(todo)?todo.outcome?'编辑结果':'记结果':'写进展';
        return <motion.div className="qn-work-slot" key={todo.id} {...rowMotion(item)}
          ref={todo.id===targetTodo?focused:undefined} data-located={todo.id===targetTodo||undefined}>
          <HomeTaskCheck action={item.action} done={done} title={label} kind="日程"/>
          <button type="button" className="qn-agenda-time" title="编辑日程" aria-label={'编辑日程 · '+label} aria-describedby={timeId+index} onClick={()=>onEdit(todo.id)}>
            <time id={timeId+index} dateTime={todo.dueAt} aria-label={date+' '+time}>{time}{date!==day&&<small>{date.slice(5).replace('-','/')}</small>}</time>
          </button>
          <button type="button" className="qn-agenda-title" disabled={!line} title="定位原文" onClick={()=>{
            const start=lines.slice(0,todo.lineIndex).reduce((n,s)=>n+s.length+1,0);
            onRecall(makeSelection(body,start,start+line.length));
          }}><span className="qh-check-title">{label}</span></button>
          {occurrence&&(independent(todo)||linked(todo.id)&&occurrence.task)&&<button type="button" className="qh-entry-status qn-work-log-open" disabled={busy}
            data-tone={statusTone(agendaStatus(occurrence.entry))}
            aria-label={action+' · '+label} title={agendaStatus(occurrence.entry)+' · '+action} aria-haspopup="dialog" onClick={()=>void open(todo)}>
            <Icon name="pencil" size={13}/><span>{action}</span></button>}
          {occurrence?.slot.projectId&&<p className="qn-work-log-line">{occurrence.path}</p>}
          {project&&task&&occurrence&&<div className="qn-agenda-links">
            <button type="button" onClick={()=>openTask(task.id)}>{row?.status||agendaStatus(occurrence.entry)} · {reply?'查看回复':'打开任务'} <Icon name="arrow-right" size={13}/></button>
            {!occurrence.entry.done&&<TaskParallelEntry snapshot={project} task={task} disabled={busy} onStarted={()=>openTask(task.id)}/>}
            {reply&&reply!==summary&&<p>{resultExcerpt(reply,120)}</p>}
            {scheduleFollowUps(project,occurrence.entry).map(next=><button type="button" key={next.id}
              onClick={()=>openTask(next.id)}>后续任务 · {next.title} {next.status}</button>)}
          </div>}
          {summary&&<p className="qn-work-log-line" title={summary}>{resultExcerpt(summary,110)}</p>}
        </motion.div>;
      })}

    {target&&slot&&createPortal(linked(target.id)&&slot.taskId&&slot.projectId?
      <ProgressDialog origin={{kind:'note',noteId:note.id}} projects={projects} notes={[note]} prepare={prepare}
        initial={{projectId:slot.projectId,taskId:slot.taskId,slot}} onDismiss={close}/>:target.completedAt?
      <ScheduleOutcomeDialog noteId={note.id} todo={target} projects={projects} onClose={close}/>:
      <ModalDialog className="qa-progress qn-work-log" aria-label="日程进展" initialFocus="textarea" onDismiss={close}>
        <header><div><small>{current?.path||'日程进展'} · {whenLabel(slot)}</small>
          <h2>{target.scheduleTitle||target.text}</h2></div>
          <DialogCloseButton label="关闭日程进展" onClick={close}/>
        </header>
        <ScheduleProgressLog startWriting sourceNote={note} entryKey={'note:'+note.id+':'+target.id} done={false}
          records={target.progress} date={noteDueLabel(target).date} dueAt={Date.parse(target.dueAt)}
          experienceSource={{title:target.scheduleTitle||target.text,noteId:note.id}}
          submit={async(id,text,move)=>{
            await recordProgress(api,{id,text,move,slot,origin:{kind:'note',noteId:note.id}});
            if(move)choose(prev=>prev===chosen&&prev?{...prev,movedTo:Date.parse(move.dueAt)}:prev);
          }}/>
      </ModalDialog>,document.body)}
    {error&&<p role="alert">{error}</p>}
  </section>;
}
