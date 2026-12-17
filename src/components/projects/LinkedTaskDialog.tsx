import { resultReceiptId } from '../../data/noteReceipts';
import { interruptedDispatch } from '../../data/taskClosure';
import { mutateKnowledge } from '../../data/knowledgeStore';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ProjectSpaceTaskDrawer } from '../../../ui/workbench/ProjectSpaceTasks';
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
export function LinkedTaskDialog({target,projects,onClose,onAttention,onOpenNote,recordActions,cover,initialTab}:{
  recordActions?:ReactNode;cover?:string;initialTab?:0|1;
  target:LinkedTask;projects:Snapshot[];onClose:()=>void;onAttention:(id:string)=>void;onOpenNote:OpenNoteSource
}) {
  const {refreshProjects,toast}=useWorkdeck();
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
      void mutateKnowledge(library=>{
        const note=library.notes.find(n=>n.id===scope.originNoteId);
        if(note && !note.readReceiptIds?.includes(id))note.readReceiptIds=[...(note.readReceiptIds??[]),id];
      }).catch(()=>toast('已读标记未保存。','error'));
    }}
    resultId={scope.resultId} inlinePermissions onShowTask={()=>setScope({projectId:scope.projectId,taskId:scope.taskId})}
    onOpenNote={(...args)=>{onClose();onOpenNote(...args);}} onAttention={id=>{onClose();onAttention(id);}}/>;
  if(!project || !branch)return <ModalDialog className="qps-task-drawer" aria-label="任务详情" onDismiss={onClose} dismissOnBackdrop>
    <header className="qps-task-drawer-head"><DialogCloseButton label="关闭任务面板" onClick={onClose}/></header>
    <div className="qps-task-drawer-body">{management || <p role="status">{checked?'原任务已不可用。':'正在读取任务…'}</p>}</div>
  </ModalDialog>;
  return <ProjectSpaceTaskDrawer key={JSON.stringify(scope)} snapshot={project} branch={branch} onClose={onClose}
    initialReportId={scope.resultId} recordActions={recordActions} cover={cover}
    initialTab={initialTab??(management && (scope.resultId || scope.attentionId || row?.group==='attention') ? 3 : 0)}
    management={management} managementArtifact={artifact}/>;
}
