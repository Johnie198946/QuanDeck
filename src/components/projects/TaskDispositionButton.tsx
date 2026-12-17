import {useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {pendingTaskSessions,settleTask,type TaskDisposition} from '../../data/taskDisposition';
import {canReopenTask} from '../../data/projections/taskLinks';
import type {Snapshot} from '../../data/types';
import {useWorkdeck} from '../../state/WorkdeckContext';
import {ConfirmDialog} from '../ui/ConfirmDialog';
import {Icon} from '../ui/Icon';
import './task-disposition.css';

type Target={snapshot:Snapshot;taskId:string;action:TaskDisposition;onSaved?:()=>void};
const labels={complete:'完成任务',discard:'废止任务',reopen:'重新打开'};
export function TaskDispositionButton({snapshot,taskId,action='discard',onSaved,disabled}:Omit<Target,'action'>&{
  action?:TaskDisposition;disabled?:boolean;
}){
  const [target,review]=useState<Target>();
  const task=snapshot.tasks[taskId],state=snapshot.collaboration?.tasks[taskId];
  if(!target&&(!task||state?.archived||(action==='reopen'?!canReopenTask(snapshot,task):
    task.manualClosure||task.completion||state?.status==='done'||state?.status==='cancelled'||action==='complete'&&state?.status==='in_review')))return null;
  const label=labels[action];
  return <>
    <button type="button" disabled={disabled||!!target} className="qd-task-dispose" data-action={action}
      title={label} aria-haspopup="dialog" aria-label={label+' · '+task.title} onClick={()=>review({snapshot,taskId,action,onSaved})}>
      <Icon name={action==='discard'?'x-circle':action==='reopen'?'reply':'check-circle'} size={14}/>{action==='discard'?'废止':label}
    </button>
    {target&&<TaskDispositionDialog {...target} onClose={()=>review(undefined)}/>}
  </>;
}

export function TaskDispositionDialog({snapshot,taskId,action,onSaved,onClose}:Target&{onClose:()=>void}){
  const {api,refreshProjects,toast}=useWorkdeck();
  const [note,write]=useState('');
  const [error,fail]=useState('');
  const [busy,wait]=useState(false);
  const pending=useRef(false);
  const archived=action==='discard',reopen=action==='reopen';
  const label=labels[action],task=snapshot.tasks[taskId];
  const stop=!reopen&&pendingTaskSessions(snapshot,taskId).length>0;
  async function apply(){
    if(pending.current)return;
    pending.current=true;wait(true);fail('');
    try{
      await settleTask(api,snapshot,taskId,action,note);
      onClose();
      toast(archived?'任务已废止，历史记录已保留':reopen?'任务已重新打开':'任务已手动完成');
      onSaved?.();
    }catch(e){fail(e instanceof Error?e.message:'未能更新，请稍后重试。');}
    finally{
      await refreshProjects().catch(()=>toast('请重新打开项目查看任务状态','error'));
      wait(false);pending.current=false;
    }
  }
  return createPortal(<ConfirmDialog title={label+'？'} subject={task.title} destructive={archived?'discard':false}
    className="qd-task-disposition" confirmLabel={busy?'正在处理…':reopen?'重新打开':stop?(archived?'停止并废止':'停止并完成'):archived?'确认废止':'确认完成'}
    text={reopen?'已记录的成果和进展会保留。任务回到待开始，关联待办一起更新。':
    (stop?'将先停止此任务关联的 Agent 执行。':'')+(archived?'任务将退出待办，移到「已完成」并标记为「已废止」。不计入项目成果，保留原始需求、回复和附件。':
      '任务和关联待办会一起标为完成。保留现有回复，不会代你通过成果验收。')}
    onClose={onClose} onConfirm={()=>void apply()} busy={busy} error={error}>
    {archived&&<label>废止说明（可选）<textarea rows={2} aria-label="废止说明（可选）" maxLength={2000} value={note} disabled={busy}
      placeholder="以后回看这条任务时可以看到原因" onChange={e=>write(e.target.value)}/></label>}
    {action==='complete'&&<label>完成说明（选填）<textarea rows={3} maxLength={2000} value={note} disabled={busy}
      placeholder="写下取得的结果，稍后可以回看" onChange={e=>write(e.target.value)}/></label>}
  </ConfirmDialog>,document.body);
}
