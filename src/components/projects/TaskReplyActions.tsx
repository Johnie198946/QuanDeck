import {useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import {confirmRelayReplyCommand} from '../../data/collaboration';
import {relayReplyRef, type RelayReply} from '../../data/relayReply';
import {changedDispatch, changedReply, discardDispatchIssue, discardReplyIssue, type DiscardTarget, type InterruptedDispatch} from '../../data/taskClosure';
import {taskDisplayTitle} from '../../data/taskDisplayTitle';
import type {Snapshot} from '../../data/types';
import {useWorkdeck} from '../../state/WorkdeckContext';
import {ConfirmDialog} from '../ui/ConfirmDialog';
import {Icon} from '../ui/Icon';
import './task-reply-actions.css';

type Props = {
  project:Snapshot;
  taskId:string;
  itemId?:string;
  surface:'task'|'receipt'|'comment'|'agenda';
  confirmOnly?:boolean;
  onError?:(message:string)=>void;
} & ({reply:RelayReply; interrupted?:never} | {reply?:never; interrupted:InterruptedDispatch});

interface DiscardDraft {
  projectId:string;
  taskId:string;
  version:number;
  target:DiscardTarget;
  title:string;
  note:string;
}

/** Keep the identity of the reply or failed dispatch fixed while the dialog is open. */
export function TaskReplyActions({project,taskId,itemId,reply,interrupted,surface,onError,confirmOnly}:Props) {
  const {api,refreshProjects,toast}=useWorkdeck();
  const lock=useRef(false);
  const [busy,setBusy]=useState<'confirm'|'discard'>();
  const [error,setError]=useState('');
  const [draft,setDraft]=useState<DiscardDraft>();
  const task=project.tasks[taskId];
  const version=project.collaboration?.tasks[taskId]?.version ?? 1;
  const canStop=api.mode==='live';
  const stale=draft && (draft.version!==version || draft.projectId!==project.project.id || draft.taskId!==taskId);
  const issue=draft && ('dispatchId' in draft.target
    ? stale ? changedDispatch : discardDispatchIssue(project,taskId,draft.target,canStop)
    : stale ? changedReply : discardReplyIssue(project,taskId,draft.target,canStop));
  const compact=surface==='comment';
  const drawer=surface==='task';

  function openDiscard() {
    if (lock.current || itemId || reply?.confirmed) return;
    setError('');
    onError?.('');
    setDraft({projectId:project.project.id,taskId,target:reply ? relayReplyRef(reply) : interrupted,version,
      title:taskDisplayTitle(task,[]),note:''});
  }

  async function decide(choice:RelayReply|DiscardDraft) {
    const discard='target' in choice;
    if (lock.current || (discard ? issue || itemId : choice.confirmed)) return;
    lock.current=true;
    setBusy(discard?'discard':'confirm');
    setError('');
    onError?.('');
    try {
      const result=discard
        ? await api.endTask(choice.projectId,choice.taskId,choice.note.trim(),choice.version,choice.target)
        : await api.collaborate(confirmRelayReplyCommand(project,taskId,itemId,choice));
      if (!result.ok) throw Error(result.message || '操作未保存，请重试。');
      setDraft(undefined);
      toast(!discard?'已确认这次回复':interrupted?'任务已废止':'任务已废止，回复已保留');
    } catch (cause) {
      const message=cause instanceof Error ? cause.message : '操作未保存，请重试。';
      if (discard || !onError) setError(message);
      else onError(message);
    } finally {
      await refreshProjects().catch(()=>toast('任务状态暂未刷新。','error'));
      lock.current=false;
      setBusy(undefined);
    }
  }

  if (!task || task.manualClosure || (reply?.confirmed && !drawer)) return null;
  return <>
    <span className="qr-reply-actions" role="group" aria-label={interrupted?'处理中断任务':'处理任务回复'} data-surface={surface}>
      {reply && <button type="button" className="qd-btn ghost small" disabled={!!busy || reply.confirmed}
        data-activity-control="action.accept" aria-busy={busy==='confirm' || undefined}
        aria-label={compact && !busy?'确认这次回复':undefined} onClick={()=>void decide(reply)}>
        <Icon name="check-circle" size={16}/>
        {busy==='confirm'?'确认中…':reply.confirmed?'已确认':surface==='receipt'?'确认这次回复':'确认回复'}
      </button>}
      {!confirmOnly && !itemId && !reply?.confirmed && <button type="button" className="qd-btn ghost small"
        aria-haspopup="dialog" disabled={!!busy} onClick={openDiscard}>
        <Icon name="x-circle" size={16}/>废止任务
      </button>}
    </span>
    {!draft && error && <span className="qr-reply-error" role="alert">{error}</span>}
    {draft && createPortal(<ConfirmDialog destructive="discard" className="qd-delete-work-confirm qr-discard-reply"
      title="废止任务？" subject={draft.title} confirmLabel={busy==='discard'?'废止中…':'确认废止'}
      text={'任务将移入「已完成」并标为「已废止」。\n'+
        (interrupted ? '保留原始需求和执行记录，不会重新发送。' :
          (canStop && !reply.session.runtime?.stoppedConfirmed?'本轮会话将停止。':'')+'原回复会保留，不会被采纳。')}
      busy={!!busy} error={issue || error} confirmDisabled={!!issue} onConfirm={()=>void decide(draft)}
      onClose={()=>{if (!lock.current) {setDraft(undefined);setError('');}}}>
      <textarea aria-label="废止说明（可选）" placeholder="废止说明（可选）" rows={2} maxLength={10000}
        value={draft.note} disabled={!!busy} onChange={event=>setDraft({...draft,note:event.target.value})}/>
    </ConfirmDialog>,document.body)}
  </>;
}
