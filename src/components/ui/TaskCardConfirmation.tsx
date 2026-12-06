import {useRef,useState} from 'react';
import {ReviewDialogFrame} from '../../../ui/workbench/MonitorReviewDialog';
import {Icon} from './Icon';
import {taskKey} from '../../data/collaboration';
import {executionQuestion} from '../../data/derive';
import {priorityStartAction,taskQuestionSession} from '../../data/taskConfirmation';
import type {Snapshot} from '../../data/types';
import {desktopHost} from '../../integration/desktop';
import {useWorkdeck} from '../../state/WorkdeckContext';
import {taskInputDeliveryState} from '../../../ui/workbench/projectSpaceTaskActivity';
import {ActivityReply} from '../deck/ActivityReply';
import './task-card-confirmation.css';

type Scope={snapshot:Snapshot; taskId:string; itemId?:string};
export function TaskCardConfirmation({snapshot,taskId,itemId,priorityOnly=false}:Scope & {priorityOnly?:boolean}) {
  const task=snapshot.tasks[taskId],key=taskKey(taskId,itemId);
  const unit=snapshot.collaboration?.tasks[key];
  if (!task || task.manualClosure || task.completion || unit?.archived || ['done','cancelled'].includes(unit?.status??'')) return null;
  const title=unit?.title || task.title;
  const session=!priorityOnly && taskQuestionSession(snapshot,taskId,itemId);
  if (session) {
    const question=executionQuestion(session,snapshot)!;
    const requestId=Object.values(session.runtime?.requests??{}).map(x=>x.token??x.id).join(',') || session.runtime?.request?.token || session.runtime?.request?.id || session.rounds.at(-1)?.id;
    return <SourceQuestion key={JSON.stringify([session.id,session.runtime?.runId,requestId,question])} session={session} snapshot={snapshot} title={title} question={question}/>;
  }
  const job=snapshot.projectPlanning?.priorityAssessments?.[key];
  if (!job || job.status!=='question' && !job.executionInputId) return null;
  const start=!!priorityStartAction(snapshot,taskId,itemId);
  const asking=job.status==='question' && job.question && !snapshot.projectPlanning?.tasks[key]?.priority;
  const retry=!asking && start && job.executionInputId && taskInputDeliveryState(snapshot,taskId,itemId,job.executionInputId)==='unsent' ? job.executionInputId : undefined;
  if (!asking && !retry) return null;
  return <PriorityQuestion key={JSON.stringify([snapshot.project.id,key,asking?job.question:retry,job.history?.length])} snapshot={snapshot} taskId={taskId}
    itemId={itemId} title={title} question={job.question??''} start={start} retry={retry}/>;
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

function PriorityQuestion({snapshot,taskId,itemId,title,question,start,retry}:Scope & {title:string;question:string;start:boolean;retry?:string}) {
  const {refreshProjects,toast}=useWorkdeck();
  const [open,setOpen]=useState(false),[answer,setAnswer]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const sending=useRef(false);
  async function send() {
    if (sending.current || !retry && !answer.trim()) return;
    sending.current=true;setBusy(true);setError('');
    try {
      const host=desktopHost();
      if (!host?.answerTaskPriority) throw Error('请在桌面端回答此问题。');
      const sent=await host.answerTaskPriority({projectId:snapshot.project.id,taskId,itemId,question,answer:answer.trim(),start,retryInputId:retry});
      if (sent && !sent.ok) throw Error(sent.message);
      setOpen(false);
      toast(sent?.message || '回答已保存。');
    } catch(cause) {
      const message=cause instanceof Error ? cause.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/,'') : '暂时无法提交回答，请重试。';
      setError(message);toast(message,'error');
    } finally {
      try {await refreshProjects();} catch {toast('列表暂时无法刷新，请稍后重试。','error');}
      sending.current=false;setBusy(false);
    }
  }
  return <div className="qd-card-confirm">
    {retry ? <button type="button" className="qd-card-question" onClick={()=>void send()} disabled={busy}>{busy?'正在启动…':'回答已保存 · 重新启动'}</button>
      : <QuestionButton label="待你确认" question={question} open={open} onClick={()=>setOpen(true)}/>}
    {open && !retry && <ReviewDialogFrame title="确认任务信息" caption={title} className="qd-question-dialog"
      busy={busy} close={()=>setOpen(false)} focusAnswer>
      <form className="qd-card-answer" onSubmit={e=>{e.preventDefault();void send();}}>
        <div className="qd-question-fields">
          <label className="qd-question-prompt">{question}
            <textarea placeholder="填写你的回答…" rows={3} value={answer} maxLength={1200} disabled={busy}
              onChange={e=>setAnswer(e.target.value)}/>
          </label>
          {error && <p role="alert" className="qd-inline-error">{error}</p>}
        </div>
        <footer className="qmr-actions"><button type="button" disabled={busy} onClick={()=>setOpen(false)}>取消</button>
          <button className="qmr-primary" type="submit" disabled={busy || !answer.trim()}>{busy?'正在提交…':start?'确认并启动':'确认回答'}</button></footer>
      </form>
    </ReviewDialogFrame>}
    {retry && error && <span role="alert">{error}</span>}
  </div>;
}
