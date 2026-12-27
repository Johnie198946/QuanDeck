import {pendingSessionStatus, sessionView} from '../derive';
import {sessionProgress} from '../executionProgress';
import type {ReceiptAnchor} from '../noteReceipts';
import {replyIncludesNoteInput} from '../relayReply';
import type {Snapshot} from '../types';

// An individual run cannot stand in for a parallel task's aggregate status.
// Actionable requests still take precedence, including a held team member.
export function noteTaskStatus(live:ReturnType<typeof noteTaskProgress>[number]|undefined,status:string){
  if(live?.pending==='waiting_permission')return '等我授权';
  if(live?.pending==='waiting_reply')return '等我回复';
  return status;
}

// A task can have several source notes, anchors and earlier runs. Show only
// current executions that actually received an input belonging to this note.
export function noteTaskProgress(noteId:string, anchors:ReceiptAnchor[], projects:Snapshot[]) {
  const sources=new Map(anchors.filter(anchor=>anchor.noteId===noteId).flatMap(anchor=>(anchor.sources ?? []).map(source=>
    [JSON.stringify([source.projectId,source.taskId]),source] as const)));
  return [...sources.values()].flatMap(({projectId,taskId,title})=>{
    const project=projects.find(p=>p.project.id===projectId);
    const task=project?.tasks[taskId];
    if(!project || project.project.deletedAt || !task || project.collaboration?.tasks[taskId]?.archived || task.manualClosure || task.completion)return [];
    return task.sessionIds.flatMap(id=>{
      const session=project.sessions[id],runtime=session?.runtime;
      if(!runtime || session.linkedAsHistory || session.taskId!==taskId || runtime.taskId!==taskId ||
         runtime.projectId!==projectId || runtime.workItemId || runtime.purpose!=='execution' ||
         runtime.stoppedConfirmed || runtime.disconnected || session.dispatchPhase!=='acknowledged' ||
         !task.inputs?.some(input=>input.noteSource?.noteId===noteId && replyIncludesNoteInput(runtime,input.id,session.lastActivity)))return [];
      const progress=sessionProgress(session);
      // A relay also ends an ordinary answer in waiting_reply. Only a live source
      // request is actionable, and an interrupted session must never be revived here.
      const pending=pendingSessionStatus(session);
      if(!progress || runtime.handedOffTo || (!['flowing','queued'].includes(progress.state) &&
        (!pending || sessionView(session)!==pending)))return [];
      const at=runtime.acceptedAt || session.startedAt;
      const agent=project.agents.find(agent=>agent.id===session.agentId)?.name || 'Agent';
      // While the turn is running this is an Agent message, not the final receipt.
      const latest=session.rounds.at(-1);
      const update=runtime.relay && latest && latest.id===runtime.finalReplyId &&
        !runtime.publicReplyIds?.includes(latest.id) && latest.reply.trim();
      return [{key:JSON.stringify([projectId,id,runtime.runId]),agent,title,at,progress,update,pending,project,session,taskId}];
    });
  }).sort((a,b)=>(a.at ?? '').localeCompare(b.at ?? ''));
}
