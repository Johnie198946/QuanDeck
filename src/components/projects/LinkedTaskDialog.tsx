import {useKnowledgeLibrary} from '../knowledge/useKnowledgeLibrary';
import {taskNotes} from '../../data/projections/noteConnections';
import { LoadingState } from '../ui/LoadingState';
import { resultReceiptId } from '../../data/noteReceipts';
import { interruptedDispatch } from '../../data/taskClosure';
import { markNoteReceiptsRead } from '../../data/knowledgeStore';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ProjectSpaceTaskDrawer } from '../../../ui/workbench/ProjectSpaceTasks';
import { taskReviewFollowUp } from '../../data/projections/projectTaskDeliveries';
import { buildProjectBranches } from '../../data/projections/projectBranches';
import { inboxRows, type InboxTarget } from '../../data/projections/agentInboxData';
import type { Snapshot } from '../../data/types';
import { useWorkdeck } from '../../state/WorkdeckContext';
import { useProductAttention } from '../deck/ProductExecution';
import { ModalDialog, DialogCloseButton } from '../ui/ModalDialog';
import { InboxTaskDetail } from './InboxTaskDetail';
import type { OpenNoteSource } from './NoteDispatchTrail';

export type LinkedTask=InboxTarget & { taskId:string; resultId?:string; originNoteId?:string };

/** Resolve links against live snapshots. Never navigate away from the note or monitor. */
export function LinkedTaskDialog({target,projects,onClose,onAttention,onOpenNote,onOpenGuide,recordActions,cover,initialTab}:{
  onOpenGuide?:(project:string,key:string)=>void;
  recordActions?:ReactNode;cover?:string;initialTab?:0|1|'latest';
  target:LinkedTask;projects:Snapshot[];onClose:()=>void;onAttention:(id:string)=>void;onOpenNote:OpenNoteSource
}) {
  const {refreshProjects,toast}=useWorkdeck();
  const {library}=useKnowledgeLibrary();
  const [artifact,setArtifact]=useState<string>();
  const [scope,setScope]=useState(target);
  const project=projects.find(p=>p.project.id===scope.projectId);
  const {state,now}=useProductAttention(projects);
  const branch=useMemo(()=>project && buildProjectBranches(project).find(b=>b.taskId===scope.taskId &&
    b.itemId===scope.itemId),[project,scope]);
  const row=useMemo(()=>project && inboxRows([project],scope,state,now).find(r=>r.task.id===scope.taskId),[project,scope,state,now]);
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
    <header className="qps-task-drawer-head"><DialogCloseButton label="关闭任务面板" onClick={onClose}/></header>
    <div className="qps-task-drawer-body">{management || (checked ? <p role="status">原任务已不可用。</p> : <LoadingState>正在读取任务</LoadingState>)}</div>
  </ModalDialog>;
  const decision=taskReviewFollowUp(project,scope.taskId,scope.itemId);
  // A return reminder describes this review. Real permission, question and repair actions take priority.
  const attention=row?.attention;
  const otherAlert=attention&&(!attention.returned||attention.itemId!==scope.itemId);
  const directed=scope.resultId||scope.attentionId||initialTab===1||otherAlert||row?.receiptRepair;
  const recover=decision?.kind==='returned'&&decision.supplement&&management;
  const landing=decision&&!directed ? (recover?3:2) : initialTab==='latest' ? 1 : initialTab;
  return <ProjectSpaceTaskDrawer key={JSON.stringify(scope)} snapshot={project} branch={branch} onClose={onClose}
    notes={!branch.item?taskNotes(library.notes,project.project.id,branch.task):[]}
    openGuide={onOpenGuide&&((key)=>{onClose();onOpenGuide(project.project.id,key);})}
    openNote={id=>{onClose();onOpenNote(id)}}
    initialReportId={scope.resultId} recordActions={recordActions} cover={cover}
    decision={decision} initialTab={landing??(branch.task.parallel && !branch.task.parallel.merge && !scope.itemId && !scope.resultId
      ? 0 : management && (scope.resultId || scope.attentionId || row?.group==='attention') ? 3 : 0)}
    management={management} managementArtifact={artifact}/>;
}
