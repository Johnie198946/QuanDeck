import {useState} from 'react';
import {ReviewDialogFrame} from '../../../ui/workbench/MonitorReviewDialog';
import {Icon} from './Icon';
import {taskKey} from '../../data/collaboration';
import {executionQuestion} from '../../data/derive';
import {taskQuestionSession} from '../../data/taskConfirmation';
import type {Snapshot} from '../../data/types';
import {useWorkdeck} from '../../state/WorkdeckContext';
import {ActivityReply} from '../deck/ActivityReply';
import './task-card-confirmation.css';

type Scope={snapshot:Snapshot; taskId:string; itemId?:string};
export function TaskCardConfirmation({snapshot,taskId,itemId}:Scope) {
  const task=snapshot.tasks[taskId],key=taskKey(taskId,itemId);
  const unit=snapshot.collaboration?.tasks[key];
  if (!task || task.manualClosure || task.completion || unit?.archived || ['done','cancelled'].includes(unit?.status??'')) return null;
  const title=unit?.title || task.title;
  const session=taskQuestionSession(snapshot,taskId,itemId);
  if (session) {
    const question=executionQuestion(session,snapshot)!;
    const requestId=Object.values(session.runtime?.requests??{}).map(x=>x.token??x.id).join(',') || session.runtime?.request?.token || session.runtime?.request?.id || session.rounds.at(-1)?.id;
    return <SourceQuestion key={JSON.stringify([session.id,session.runtime?.runId,requestId,question])} session={session} snapshot={snapshot} title={title} question={question}/>;
  }
  return null;
}

function QuestionButton({label,question,open,onClick}:{label:string;question:string;open:boolean;onClick:()=>void}) {
  return <button className="qd-card-question" type="button" aria-haspopup="dialog" aria-expanded={open}
    aria-label={label+' · '+question} title={question} onClick={onClick}>
    <span>{label} · {question}</span><Icon name="chevron-right" size={12}/>
  </button>;
}

function SourceQuestion({session,snapshot,question,title}:{session:NonNullable<ReturnType<typeof taskQuestionSession>>;snapshot:Snapshot;question:string;title:string}) {
  const {openSourceSession}=useWorkdeck();
  const [open,setOpen]=useState(false),[busy,setBusy]=useState(false);
  const structured=!!Object.keys(session.runtime?.requests??{}).length || !!session.runtime?.request;
  return <div className="qd-card-confirm">
    <QuestionButton label="待你回复" question={question} open={open} onClick={()=>setOpen(true)}/>
    {open && <ReviewDialogFrame title="回答任务问题" caption={title} className="qd-question-dialog" busy={busy} close={()=>setOpen(false)} focusAnswer>
      <div className="qd-question-fields">
        {!structured && <p className="qd-question-prompt">{question}</p>}
        <ActivityReply projectDialog snapshot={snapshot} session={session} onOpen={()=>{setOpen(false);openSourceSession(session.id);}}
          onBusyChange={setBusy} onAnswered={()=>setOpen(false)} confirmTask/>
      </div>
    </ReviewDialogFrame>}
  </div>;
}
