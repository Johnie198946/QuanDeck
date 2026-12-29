import {TaskParallelEntry} from '../../src/components/projects/TaskParallelEntry';
import { ModalDialog } from '../../src/components/ui/ModalDialog';
import { useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Snapshot } from '../../src/data/types';
import { useWorkdeck } from '../../src/state/WorkdeckContext';
import { Icon } from '../../src/components/ui/Icon';

import { acceptedNextStepSource, nextStepRequestKey, type AcceptedNextSource, type AcceptedTarget } from '../../src/data/projections/acceptedNextStepSource';
import './accepted-next-step.css';

type OpenTask=(projectId:string,taskId:string)=>void;
interface Props {s:Snapshot;target:AcceptedTarget;onOpenTask?:OpenTask}

export function AcceptedResultNextStep({s,target,onOpenTask}:Props) {
  const [editing,setEditing]=useState<AcceptedNextSource>();
  const source=acceptedNextStepSource(s,target);
  if(!source&&!editing)return null;
  return <>
    {source&&<button type="button" className="qmr-next-trigger" onClick={()=>setEditing(source)}>用这版继续下一步<Icon name="arrow-right" size={14}/></button>}
    {editing&&<NextStepDialog source={editing} current={source} snapshot={s} close={()=>setEditing(undefined)} openTask={onOpenTask}/>}
  </>;
}

function NextStepDialog({source,current,snapshot,close,openTask}:{source:AcceptedNextSource;current?:AcceptedNextSource;snapshot:Snapshot;close:()=>void;openTask?:OpenTask}) {
  const {api,refreshProjects}=useWorkdeck();
  const [goal,setGoal]=useState(''),[step,setStep]=useState<'goal'|'preview'|'saved'>('goal');
  const [result,setResult]=useState<{id:string;replayed:boolean}>();
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const pending=useRef(false),field=useRef<HTMLTextAreaElement>(null);
  const heading=useId(),previewButton=useRef<HTMLButtonElement>(null),savedTitle=useRef<HTMLHeadingElement>(null);
  const valid=!!current&&current.projectId===source.projectId && current.taskKey===source.taskKey &&
    current.pin.artifactId===source.pin.artifactId && current.pin.handoffHash===source.pin.handoffHash && current.pin.reviewId===source.pin.reviewId;
  const title=goal.trim().split(/\r?\n/)[0].trim().slice(0,200);
  useLayoutEffect(()=>{
    if(step==='goal')field.current?.focus();
    if(step==='preview')previewButton.current?.focus();
    if(step==='saved')savedTitle.current?.focus();
  },[step]);
  async function confirm() {
    if(!valid||pending.current||!title||step!=='preview')return;
    pending.current=true;setBusy(true);setError('');
    try {
      const input={sourceTaskKey:source.taskKey,title,goal:goal.trim(),execute:false,expectedSource:source.pin,
        idempotencyKey:await nextStepRequestKey(source,goal)};
      const response=await api.createTaskFromHandoff(source.projectId,input);
      if(!response.ok||!response.taskId)throw Error(response.message||'暂未收到任务编号，可以重试。');
      setResult({id:response.taskId,replayed:!!response.replayed});setStep('saved');
      void refreshProjects().catch(()=>setError('任务已创建，重新打开项目即可查看。'));
    } catch(cause) {setError(cause instanceof Error?cause.message:'未能创建下一步任务，请重试。');}
    finally {pending.current=false;setBusy(false);}
  }
  const savedInProject=result && snapshot.project.id===source.projectId && !snapshot.project.deletedAt &&
    !!snapshot.tasks[result.id] && !snapshot.collaboration?.tasks[result.id]?.archived;
  return createPortal(<ModalDialog className="qmr-next-dialog" aria-labelledby={heading}
    onDismiss={() => { if (!pending.current) close(); }} busy={busy}>
    <header><h2 id={heading} tabIndex={-1} ref={savedTitle}>{step==='saved'?(result?.replayed?'已找到这项下一步任务':'下一步任务已创建'):step==='preview'?'确认下一步任务':'用这版继续下一步'}</h2>
      <button data-qd-dismiss type="button" className="qmr-next-close" aria-label="关闭下一步" disabled={busy} onClick={close}><Icon name="close" size={17}/></button></header>
    {step==='saved'? <><p className="qmr-next-title">{title}</p><p className="qmr-next-muted">已存入「{source.projectName}」，待分派。</p>
      <footer><button type="button" onClick={close}>完成</button>
        {result&&savedInProject&&<TaskParallelEntry snapshot={snapshot} task={snapshot.tasks[result.id]}
          onStarted={()=>{close();openTask?.(source.projectId,result.id);}}/>}
        {openTask&&savedInProject&&result&&<button type="button" className="primary" onClick={()=>{close();openTask(source.projectId,result.id);}}>打开新任务</button>}</footer></> :
      <form onSubmit={event=>{event.preventDefault();if(!valid||!title||pending.current)return;if(step==='goal')setStep('preview');else void confirm();}}>
        <section className="qmr-next-source" aria-label="已验收来源"><span>{source.projectName} / {source.taskTitle}</span><p><strong>{source.artifactTitle}</strong><small>已验收 · v{source.pin.version}</small></p>
          {source.excerpt&&<p className="qmr-next-excerpt">{source.excerpt}</p>}
          {!!source.attachments.length&&<details><summary>{source.attachments.length} 个来源附件</summary><ul>{source.attachments.map(f=><li key={f.id}>{f.name}</li>)}</ul></details>}
        </section>
        {step==='goal'?<label>下一步目标<textarea ref={field} rows={3} maxLength={12000} required value={goal} onChange={event=>{setGoal(event.target.value);setError('');}} placeholder="写下希望基于这份成果完成的事"/></label>:
          <section className="qmr-next-goal"><h3>下一步目标</h3><p>{goal.trim()}</p><small>将创建待分派任务，并将这版已验收成果设为前置来源。</small></section>}
        {(!valid||error)&&<p role="alert" className="qmr-next-error">{error||'这版成果或验收记录已变化，请重新打开当前版本。'}</p>}
        <footer>{step==='preview'&&<button type="button" disabled={busy} onClick={()=>{setError('');setStep('goal');}}>返回修改</button>}
          <button type="submit" ref={previewButton} className="primary" disabled={!valid||!title||busy}>{busy?'正在创建…':step==='goal'?'预览下一步':'确认创建任务'}</button></footer>
      </form>}
  </ModalDialog>,document.body);
}
