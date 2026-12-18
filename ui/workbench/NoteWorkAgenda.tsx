import {useState} from 'react';
import {createPortal} from 'react-dom';
import {ScheduleOutcomeDialog} from '../../src/components/homepage/ScheduleOutcomeDialog';
import {ScheduleProgressLog} from '../../src/components/homepage/ScheduleProgressLog';
import {DialogCloseButton,ModalDialog} from '../../src/components/ui/ModalDialog';
import {Icon} from '../../src/components/ui/Icon';
import {addNoteTodoProgress} from '../../src/data/knowledgeStore';
import {makeSelection,type KnowledgeNote,type NoteSelection} from '../../src/data/knowledgeNotes';
import {noteDueLabel,type NoteTodo} from '../../src/data/noteTodos';
import {scheduleNoteDate} from '../../src/data/projections/noteWork';
import {resultExcerpt} from '../../src/data/resultExcerpt';
import type {Snapshot} from '../../src/data/types';

export type AgendaActions={
  onEdit:(id:string)=>void;
  onComplete:(id:string,completed:boolean)=>void;
  linked:(id:string)=>boolean;
};

type Props=AgendaActions & {
  note:KnowledgeNote;body:string;todos:NoteTodo[];projects:Snapshot[];
  onRecall:(selection:NoteSelection)=>void;prepare:()=>Promise<unknown>;collapse:boolean;
};

export function NoteWorkAgenda({note,body,todos,projects,linked,onRecall,onEdit,onComplete,prepare,collapse}:Props){
  const [hiding,toggleDone]=useState(collapse);
  const [justFinished,keepVisible]=useState('');
  const [chosen,choose]=useState<{id:string;completed?:string}>();
  const [error,fail]=useState('');
  const [busy,wait]=useState(false);
  const completed=todos.filter(todo=>todo.completedAt).length;
  const day=scheduleNoteDate(note.id);
  const lines=body.split('\n');
  const agenda=todos.filter(todo=>!hiding||!todo.completedAt||todo.id===justFinished)
    .sort((a,b)=>Date.parse(a.dueAt)-Date.parse(b.dueAt));
  // Project-backed schedules write through their tasks. A follow-up must
  // keep its own receipt flow, even when the original reminder is checked.
  const independent=(todo:NoteTodo)=>!linked(todo.id)&&!todo.follows&&(!todo.followup||!!todo.followup.receivedAt);
  const target=todos.find(todo=>todo.id===chosen?.id&&todo.completedAt===chosen.completed&&independent(todo));
  const close=()=>choose(undefined);
  async function open(todo:NoteTodo){
    if(busy)return;
    wait(true);fail('');
    try{
      if(!await prepare())throw Error('请先保存笔记。');
      choose({id:todo.id,completed:todo.completedAt});
    }catch(reason){fail(reason instanceof Error?reason.message:'日程已变化，请重试。');}
    finally{wait(false);}
  }
  return <section aria-label="本篇日程">
      <div className="qn-work-heading"><h3>日程<small>已完成 {completed}/{todos.length}</small></h3>
        {completed>0&&<button type="button" aria-pressed={hiding} onClick={()=>{keepVisible('');toggleDone(!hiding);}}>{hiding?'显示已完成':'隐藏已完成'}<Icon name={hiding?'chevron-right':'chevron-down'} size={13}/></button>}
      </div>
      {agenda.map(todo=>{
        const {time,date}=noteDueLabel(todo);
        const label=todo.scheduleTitle||todo.text;
        const line=lines[todo.lineIndex];
        const last=todo.progress?.at(-1);
        const summary=todo.outcome?.text||last?.text;
        const action=todo.completedAt?todo.outcome?'编辑结果':'记结果':'写进展';
        return <div className="qn-work-slot" key={todo.id} data-done={!!todo.completedAt}>
          <input type="checkbox" checked={!!todo.completedAt} aria-label={'完成日程 · '+label}
            onChange={e=>{keepVisible(e.target.checked?todo.id:'');onComplete(todo.id,e.target.checked);}}/>
          <button type="button" title="编辑日程" aria-label={'编辑日程 · '+label} onClick={()=>onEdit(todo.id)}>
            <time dateTime={todo.dueAt}>{date!==day&&<small>{date.slice(5).replace('-','/')} </small>}{time}</time></button>
          <button type="button" disabled={!line} title="定位原文" onClick={()=>{
            const start=lines.slice(0,todo.lineIndex).reduce((n,s)=>n+s.length+1,0);
            onRecall(makeSelection(body,start,start+line.length));
          }}>{label}</button>
          {independent(todo)&&<button type="button" className="qn-work-log-open" disabled={busy}
            aria-label={action+' · '+label} aria-haspopup="dialog" onClick={()=>void open(todo)}>{action}</button>}
          {summary&&<p className="qn-work-log-line" title={summary}>{resultExcerpt(summary,110)}</p>}
        </div>;
      })}

    {target&&createPortal(target.completedAt?
      <ScheduleOutcomeDialog noteId={note.id} todo={target} projects={projects} onClose={close}/>:
      <ModalDialog className="qa-progress qn-work-log" aria-label="日程进展" initialFocus="textarea" onDismiss={close}>
        <header><div><small>日程进展 · {noteDueLabel(target).time}</small>
          <h2>{target.scheduleTitle||target.text}</h2></div>
          <DialogCloseButton label="关闭日程进展" onClick={close}/>
        </header>
        <ScheduleProgressLog startWriting sourceNote={note} entryKey={'note:'+note.id+':'+target.id} done={false}
          records={target.progress} date={noteDueLabel(target).date} dueAt={Date.parse(target.dueAt)}
          experienceSource={{title:target.scheduleTitle||target.text,noteId:note.id}}
          submit={(id,text,move)=>addNoteTodoProgress(note.id,target.id,id,text,move)}/>
      </ModalDialog>,document.body)}
    {error&&<p role="alert">{error}</p>}
  </section>;
}
