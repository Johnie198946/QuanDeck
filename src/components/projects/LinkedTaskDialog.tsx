import {useKnowledgeLibrary} from '../knowledge/useKnowledgeLibrary';
import {taskSchedules} from '../../data/projections/taskSchedule';
import {taskNotes} from '../../data/projections/noteConnections';
import { LoadingState } from '../ui/LoadingState';
import { resultReceiptId } from '../../data/noteReceipts';
import { interruptedDispatch } from '../../data/taskClosure';
import { markNoteReceiptsRead } from '../../data/knowledgeStore';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ProjectSpaceTaskDrawer } from '../../../ui/workbench/ProjectSpaceTasks';
import { taskReviewFollowUp } from '../../data/projections/projectTaskDeliveries';
import type {TaskLinkTarget} from '../../data/projections/taskConnections';
import {taskReplyHistory,replyMaterial} from '../../data/projections/taskReplyHistory';
import { buildProjectBranches } from '../../data/projections/projectBranches';
import { inboxRows, inboxRowStatus, type InboxTarget } from '../../data/projections/agentInboxData';
import type { Snapshot } from '../../data/types';
import { useWorkdeck } from '../../state/WorkdeckContext';
import { useProductAttention } from '../deck/ProductExecution';
import { ModalDialog, DialogCloseButton } from '../ui/ModalDialog';
import { InboxTaskDetail } from './InboxTaskDetail';
import type {OpenCollectionNote} from '../../../ui/workbench/ProjectSpaceCollection';

export type LinkedTask=InboxTarget & { taskId:string; memberId?:string; resultId?:string; originNoteId?:string };

/** Resolve links against live snapshots. Never navigate away from the note or monitor. */
export function LinkedTaskDialog({target,projects,onClose,onAttention,onOpenNote,onOpenSchedule,onOpenGuide,onAsk,recordActions,cover,initialTab}:{
  onOpenSchedule?:(key:string,at:number)=>void;
  onAsk?:(target:LinkedTask)=>void;
  onOpenGuide?:(project:string,key:string)=>void;
  recordActions?:ReactNode;cover?:string;initialTab?:0|1|'latest';
  target:LinkedTask;projects:Snapshot[];onClose:()=>void;onAttention:(id:string)=>void;onOpenNote:OpenCollectionNote
}) {
  const {refreshProjects,toast}=useWorkdeck();
  const {library}=useKnowledgeLibrary();
  const [artifact,setArtifact]=useState<string|null>();
  type Location=LinkedTask & {replyId?:string;tab?:number};
  const [scope,setScope]=useState<Location>(target);
  const [trail,setTrail]=useState<(typeof scope)[]>([]);
  function navigate(next?:TaskLinkTarget,from?:Pick<Location,'tab'|'replyId'|'resultId'|'memberId'>) {
    const previous=trail.at(-1);
    if(!next && !previous)return;
    setChecked(false);
    setArtifact(undefined);
    // Following a link, including a link to an already visited task, must
    // always allow a single Back to return to the view the user just left.
    if(!next){setTrail(trail.slice(0,-1));setScope(previous!);return;}
    const {taskId,itemId,replyHash,resultId}=next;
    let replyId=next.replyId;
    if(replyId && replyHash && project) {
      const original=taskReplyHistory(project,taskId,itemId).find(r=>r.id===replyId);
      if(!original || replyMaterial(original).key!==replyHash){
        toast('原回复已变化，已打开前置任务。','error');
        replyId=undefined;
      }
    }
    setTrail([...trail,{...scope,...from}]);
    setScope({projectId:scope.projectId,taskId,itemId,replyId,resultId,tab:resultId ? 1:undefined});
  }
  const project=projects.find(p=>p.project.id===scope.projectId);
  const {state,now}=useProductAttention(projects);
  const branch=useMemo(()=>project && buildProjectBranches(project).find(b=>b.taskId===scope.taskId &&
    b.itemId===scope.itemId),[project,scope]);
  const row=useMemo(()=>project && inboxRows([project],scope,state,now).find(r=>r.task.id===scope.taskId),[project,scope,state,now]);
  const schedules=useMemo(()=>taskSchedules(projects,library.notes,scope.projectId,scope.taskId,scope.itemId),
    [projects,library.notes,scope.projectId,scope.taskId,scope.itemId]);
  const notes=useMemo(()=>project&&branch&&!branch.item?taskNotes(library.notes,project,branch.task):[],[project,branch,library.notes]);
  const [checked,setChecked]=useState(false);
  useEffect(()=>{
    // A new note dispatch may be visible just before its project snapshot arrives.
    if(branch || row || checked)return;
    let stale=false;
    const finish=()=>{if(!stale)setChecked(true);};
    void refreshProjects().then(finish,finish);
    return ()=>{stale=true;};
  },[branch,row,checked,refreshProjects]);
  const management=row && <InboxTaskDetail key={JSON.stringify(scope)} row={row} itemId={scope.itemId}
    startInHeader={!!branch}
    replyActionsInHeader={!!branch && ((!artifact && branch.status==='回复待确认') ||
      (!scope.itemId && !!interruptedDispatch(row.snapshot,scope.taskId)))}
    onArtifact={setArtifact} onReadResult={record=>{
      if(!scope.originNoteId)return;
      const id=resultReceiptId(scope.projectId,scope.taskId,record);
      void markNoteReceiptsRead(scope.originNoteId,[id]).catch(()=>toast('已读标记未保存。','error'));
    }}
    resultId={scope.resultId} inlinePermissions onShowTask={()=>setScope({projectId:scope.projectId,taskId:scope.taskId})}
    onOpenNote={(...args)=>{onClose();onOpenNote(...args);}} onAttention={id=>{onClose();onAttention(id);}}/>;
  if(!project || !branch)return <ModalDialog className="qps-task-drawer" aria-label="任务详情" onDismiss={onClose} dismissOnBackdrop>
    <header className="qps-task-drawer-head"><DialogCloseButton label="关闭任务面板" onClick={onClose}/>
      {!!trail.length&&<button type="button" onClick={()=>navigate()}>返回上一项任务</button>}</header>
    <div className="qps-task-drawer-body">{management || (checked ? <p role="status">原任务已不可用。</p> : <LoadingState>正在读取任务</LoadingState>)}</div>
  </ModalDialog>;
  const decision=taskReviewFollowUp(project,scope.taskId,scope.itemId);
  // A return reminder describes this review. Real permission, question and repair actions take priority.
  const attention=row?.attention;
  const otherAlert=attention&&(!attention.returned||attention.itemId!==scope.itemId);
  const requested=trail.length?undefined:initialTab;
  const directed=scope.replyId||scope.resultId||scope.attentionId||requested===1||otherAlert||row?.receiptRepair;
  // Only link to a pending reply for the exact result in this task or child.
  const retry=decision?.kind==='returned'&&row&&row.results[0]?.artifactId===decision.artifact.id&&
    inboxRowStatus(row)==='修改意见待发送';
  const recover=decision?.kind==='returned'&&decision.supplement&&management;
  const landing=scope.replyId ? 1 : scope.memberId ? 0 : scope.tab??(decision&&!directed ? (recover?3:2) : requested==='latest' ? 1 : requested);
  return <ProjectSpaceTaskDrawer key={JSON.stringify(scope)} snapshot={project} branch={branch} onClose={onClose}
    ask={onAsk&&(()=>onAsk(scope))}
    notes={notes}
    openGuide={onOpenGuide&&((key)=>{onClose();onOpenGuide(project.project.id,key);})}
    openNote={(...args)=>{onClose();onOpenNote(...args);}} schedules={schedules}
    openSchedule={onOpenSchedule&&((key,at)=>{onClose();onOpenSchedule(key,at);})}
    initialMemberId={scope.memberId} initialReplyId={scope.replyId} openTask={navigate} back={trail.length?()=>navigate():undefined}
    initialReportId={scope.resultId} recordActions={trail.length?undefined:recordActions} cover={cover}
    decision={decision} pendingReviewReply={!!retry} initialTab={landing??(branch.task.parallel && !scope.itemId && !scope.resultId && (!branch.task.parallel.merge || !directed)
      ? 0 : management && (scope.resultId || scope.attentionId || row?.group==='attention') ? 3 : 0)}
    management={management} managementArtifact={artifact}/>;
}
