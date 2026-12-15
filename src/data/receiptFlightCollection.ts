import {hashText} from './contentHash';
import type {NoteReceipt} from './noteReceipts';
import type {ChatNote} from './projectChatRecords';
import type {Snapshot} from './types';

export type FlightReceipt = Pick<NoteReceipt,'id'|'replyTurn'> & Partial<Pick<NoteReceipt,'projectId'|'taskId'>>;
export type FlightChoice = {fields:Record<string,string>;material?:never} | {material:{title:string;body:string};fields?:never};

// A public reply can still be collected after a follow-up has become the current turn.
export function flightSource(snapshot:Snapshot,receipt:FlightReceipt) {
  const {projectId,taskId,replyTurn:turn}=receipt;
  const task=taskId && snapshot.tasks[taskId];
  if(!projectId || !taskId || !receipt.id || snapshot.project.id!==projectId || snapshot.project.deletedAt ||
     !task || snapshot.collaboration?.tasks[taskId]?.archived)throw Error('原项目或任务已移除，请重新打开。');
  if(turn){
    const session=snapshot.sessions[turn.sessionId];
    if(!session || session.taskId!==taskId || session.linkedAsHistory || !task.sessionIds.includes(session.id) ||
      !session.rounds.some(row=>row.id===turn.roundId) ||
      ![session,...session.previousTurns??[]].some(row=>row.runtime?.runId===turn.runId &&
        row.runtime?.taskId===taskId && row.runtime?.projectId===projectId))throw Error('原任务回复已变化，请重新打开批注。');
  }
  return {projectId,taskId,receiptId:receipt.id};
}

export function receiptMaterialId(receipt:FlightReceipt,material:{title:string;body:string}){
  return 'fare-'+hashText(JSON.stringify([receipt.id,material.title.trim(),material.body.trim()]));
}

export function collectedFlight(note:ChatNote|undefined,id:string) {
  if(!note || note.archivedAt)return;
  if(note.records?.some(row=>row.id===id))return '资料收藏';
  if(note.projectFlights?.some(row=>row.id===id))return '成果笔记';
  const plan=note.projectTripPlan;
  if(!plan)return;
  if(plan.ideas.some(item=>item.id===id))return '想去';
  const day=plan.days.findIndex(day=>day.items.some(item=>item.id===id));
  if(day>=0)return 'Day '+(day+1);
}
