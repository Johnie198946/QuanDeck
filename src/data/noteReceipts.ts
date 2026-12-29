import { needsSplitReview } from './splitReview';
import { deliveryPresentation, deliverySlotEntry } from './deliveryPresentation';
import { automaticReceiptRepair } from './automaticReceiptRepair';
import { intakeInputId,legacyNoteSources, type NoteSourceRef } from './noteTaskSource';
import { locateSelection, makeSelection, type KnowledgeNote, type NoteSelection } from './knowledgeNotes';
import { todoLineText } from './noteTodos';
import { selectProductAttention } from './productAttention';
import { taskDisplayTitle } from './taskDisplayTitle';
import type { PresentedResult } from './resultPresentation';
import { currentRelayReply, matchesRelayReply, relayReplyRound, replyIncludesNoteInput, type RelayReplyRef } from './relayReply';
import { taskKey } from './collaboration';
import type { Session, Snapshot } from './types';

import {noteTravelReplyFields, type NoteTravelReplyFields} from './noteTravelContext';

export const resultReceiptId=(projectId:string,taskId:string,record:{id:string;at:string})=>
  JSON.stringify([projectId,taskId,'result',record.id,record.at]);

export interface NoteReceipt extends NoteTravelReplyFields {
  replyTurn?: RelayReplyRef & {confirmed:boolean; discarded?:boolean};
  requestSessionId?: string;
  silent?: boolean;
  id: string; kind: '成果' | '提醒' | '分工' | '回复'; title: string; text: string; at: string;
  projectId: string; projectName: string; taskId: string; entry?: PresentedResult; itemId?: string; resultId?: string; attentionId?: string; blockedSessionId?: string;
}
export function isCommentReceipt(row:NoteReceipt) {
  return row.kind==='回复' || (row.kind==='成果' && !!row.entry);
}

export interface ReceiptAnchor {
  arrangement?:boolean;
  prepared?:true;
  sources?: {projectId:string; taskId:string; title:string; received:boolean}[];
  key: string; noteId: string; lineIndex: number; quote: string; selection?: NoteSelection; receipts: NoteReceipt[]; acknowledged?: {projectId:string;taskId:string};
}

export interface NoteTaskLink {
  projectId: string; taskId: string; projectName: string; title: string; createdAt: string;
}

export function receiptSelection(anchor: ReceiptAnchor, body: string): NoteSelection | undefined {
  if (anchor.arrangement)return;
  if (anchor.selection) return locateSelection(body, anchor.selection) === undefined ? undefined : anchor.selection;
  // Older row-only transfers do not carry before/after context. Reconnect only a unique exact line.
  const lines = body.split('\n');
  const match = lines.flatMap((raw, i) => todoLineText(raw) === anchor.quote ? [i] : []);
  if (match.length !== 1) return;
  const index = match[0], offset = lines.slice(0,index).reduce((n,line) => n + line.length + 1, 0);
  return makeSelection(body, offset, offset + lines[index].length);
}

export function confirmableNoteReply(project:Snapshot, row:NoteReceipt) {
  const ref = row.replyTurn;
  if (row.projectId !== project.project.id || row.kind !== '回复' || !ref) return;
  const unit = project.collaboration?.tasks[taskKey(row.taskId,row.itemId)];
  if (unit?.archived || (unit && ['done','cancelled','in_review'].includes(unit.status))) return;
  const current = currentRelayReply(project,row.taskId,row.itemId);
  if (current && matchesRelayReply(current,ref)) return current;
}

export function noteReplyStatus(row:NoteReceipt, current:ReturnType<typeof confirmableNoteReply>) {
  if (!row.replyTurn) return;
  if (row.replyTurn.discarded) return '已废止';
  if (current?.confirmed || row.replyTurn.confirmed) return '已确认';
  return current ? '待确认' : '历史回复';
}

// Only project a finished public reply back onto the note input sent in that run.
export function sourceReplies(snapshot: Snapshot, session: Session, taskId: string, inputId: string, confirmations?: ReadonlySet<string>): NoteReceipt[] {
  if (session.taskId !== taskId || session.linkedAsHistory) return [];
  const currentFinal = relayReplyRound(session)?.id;
  const discarded = snapshot.tasks[taskId]?.manualClosure?.discardedReply;
  return [session, ...(session.previousTurns ?? [])].flatMap(turn => {
    const runtime = turn.runtime;
    if (!runtime?.relay || runtime.purpose !== 'execution' || runtime.workItemId ||
        runtime.projectId !== snapshot.project.id || runtime.taskId !== taskId || turn.dispatchPhase !== 'acknowledged') return [];
    const finalId = turn === session ? currentFinal : !runtime.request && runtime.finalReplyId;
    // Scope historical public replies to the original run and note input.
    return session.rounds.flatMap(reply => {
      const confirmed = !!runtime.runId && !!confirmations?.has(JSON.stringify([session.id,runtime.runId,reply.id]));
      if ((!confirmed && reply.id !== finalId && !runtime.publicReplyIds?.includes(reply.id)) || !reply.reply.trim() || !replyIncludesNoteInput(runtime,inputId,reply.at)) return [];
      return [{
        ...(runtime.runId && {replyTurn:{sessionId:session.id,runId:runtime.runId,roundId:reply.id,confirmed:confirmed || runtime.confirmedReplyId===reply.id,
          ...(discarded?.sessionId===session.id && discarded.runId===runtime.runId && discarded.roundId===reply.id && {discarded:true})}}),
        ...noteTravelReplyFields(snapshot.tasks[taskId],session,runtime,reply),
        kind:'回复' as const, id:JSON.stringify([snapshot.project.id,taskId,'reply',session.id,reply.id]),
        title:taskDisplayTitle(snapshot.tasks[taskId], []), text:reply.reply, at:reply.at,
        projectId:snapshot.project.id, projectName:snapshot.project.name, taskId,
      }];
    });
  });
}

/** Notes keep anchors and read acknowledgements. The project owns the authoritative result. */
export function projectNoteActivity(projects: Snapshot[], notes: KnowledgeNote[], now = Date.now()) {
  const known = new Map(notes.map(note => [note.id,note]));
  const byNote = new Map<string, ReceiptAnchor[]>();
  const tasksByNote = new Map<string, NoteTaskLink[]>();
  const legacy = legacyNoteSources(projects, notes);
  for (const snapshot of projects) {
    const projectId = snapshot.project.id, projectName = snapshot.project.name;
    if (!projectId || snapshot.project.deletedAt) continue;
    const confirmedReplies = new Map<string, Set<string>>();
    for (const event of snapshot.collaboration?.events ?? []) {
      if (event.type !== 'relay_reply_confirmed' || !event.taskKey) continue;
      const confirmations = confirmedReplies.get(event.taskKey) ?? new Set<string>();
      confirmations.add(event.detail);
      confirmedReplies.set(event.taskKey, confirmations);
    }
    const sources = new Map<string, ReceiptAnchor[]>();
    const byAnchor = new Map<string, ReceiptAnchor>();
    for (const task of Object.values(snapshot.tasks)) {
      if (needsSplitReview(snapshot, task)) continue;
      const archived=snapshot.collaboration?.tasks[task.id]?.archived;
      const noteIds = new Set<string>();
      for (const input of task.inputs ?? []) {
        const ref: NoteSourceRef | undefined = input.noteSource ?? legacy.get(input.id);
        if (!ref || !known.has(ref.noteId)) continue;
        noteIds.add(ref.noteId);
        const quote = ref.selection?.quote || input.text.replace(/^来自笔记《[^\n]*》\n/,'');
        const arrangement=!!ref.prepared||!!task.workIntake&&input.id===intakeInputId(task.workIntake);
        const key = JSON.stringify([projectId, ref.noteId, arrangement?input.id:ref.selection ?? (ref.todoId?['todo',ref.todoId]:ref.lineIndex), quote]);
        let anchor = byAnchor.get(key);
        if (!anchor) {
          // A schedule owns an explicit todo ID. Re-anchor a repeated line
          // only while the current todo, text and saved body still agree.
          let selection=ref.selection,lineIndex=ref.lineIndex;
          if(ref.todoId&&!selection&&!arrangement){
            const note=known.get(ref.noteId)!;
            const todo=note.todos?.find(t=>t.id===ref.todoId&&!t.follows);
            if(todo&&todo.text===quote){
              const lines=note.body.split('\n');
              const line=lines[todo.lineIndex];
              if(line&&todoLineText(line)===quote){
                lineIndex=todo.lineIndex;
                const offset=lines.slice(0,lineIndex).reduce((n,s)=>n+s.length+1,0);
                selection=makeSelection(note.body,offset,offset+line.length);
              }
            }
          }
          anchor = { key, ...arrangement&&{arrangement}, ...ref.prepared&&{prepared:ref.prepared}, noteId:ref.noteId, lineIndex, selection, quote, receipts:[] };
          byAnchor.set(key, anchor);
        }
        const acknowledged = task.sessionIds.some(id=>{
          const session=snapshot.sessions[id];
          return session && session.taskId === task.id && !session.linkedAsHistory && [...(session.previousTurns??[]),session].some(turn=>{
            const run=turn.runtime;
            return run?.purpose==='execution' && run.projectId===projectId && run.taskId===task.id && !run.workItemId &&
              (turn.dispatchPhase==='acknowledged' && run.taskInputIds?.includes(input.id) ||
                run.controlDeliveries?.['input:'+input.id]?.status==='sent');
          });
        });
        for (const sessionId of task.sessionIds) {
          const session = snapshot.sessions[sessionId];
          if (!session) continue;
          for (const reply of sourceReplies(snapshot, session, task.id, input.id, confirmedReplies.get(task.id))) {
            if (!anchor.receipts.some(row => row.id === reply.id)) anchor.receipts.push(reply);
          }
        }
        if(archived)continue;
        if(acknowledged) anchor.acknowledged={projectId,taskId:task.id};
        const sent = anchor.sources ??= [];
        const source = sent.find(item => item.taskId === task.id);
        if (source) source.received ||= acknowledged;
        else sent.push({projectId,taskId:task.id,title:taskDisplayTitle(task, []),received:acknowledged});
        const list = sources.get(task.id) ?? [];
        if (!list.includes(anchor)) list.push(anchor);
        sources.set(task.id,list);
      }
      if(archived)continue;
      for (const noteId of noteIds) {
        const links = tasksByNote.get(noteId) ?? [];
        links.push({ projectId, taskId: task.id, projectName, title: taskDisplayTitle(task, []), createdAt: task.createdAt });
        tasksByNote.set(noteId, links);
      }
    }
    if (!sources.size) continue;
    const add = (target: ReceiptAnchor[], receipt: NoteReceipt) => {
      for (const anchor of target) if (!anchor.receipts.some(r=>r.id===receipt.id)) anchor.receipts.push(receipt);
    };
    const append = (taskId:string, entry:PresentedResult, resultId:string) => {
      const target=sources.get(taskId);
      if (!target) return;
      const { record }=entry;
      const repair = automaticReceiptRepair(snapshot, entry.artifactId);
      add(target,{ id:resultReceiptId(projectId,taskId,record), kind:'成果',
        title:record.title, text:record.text, at:record.at, entry, projectId, projectName, taskId, itemId:record.itemId, resultId,
        ...(repair && repair.state !== 'needs_help' && {silent:true}) });
    };
    const deliveries=deliveryPresentation(snapshot,{},true);
    const slotted=new Set<string>();
    for (const slot of deliveries.contributions) {
      if (!sources.has(slot.taskId)) continue;
      const result=deliverySlotEntry(snapshot,slot);
      if (!result) continue;
      append(slot.taskId,result,slot.id);
      if(result.record.outputId) slotted.add(result.record.outputId);
    }
    for (const {taskId, entry} of deliveries.history) {
      if (!entry.record.outputId || !slotted.has(entry.record.outputId)) append(taskId,entry,entry.record.id);
    }
    for (const alert of selectProductAttention([snapshot], now)) {
      if (!alert.taskId || alert.kind === 'review' || !sources.has(alert.taskId)) continue;
      add(sources.get(alert.taskId)!,{ id:JSON.stringify([projectId,'alert',alert.id]), kind:'提醒',
        title:alert.label+' · '+alert.title, text:alert.entry?.detail || alert.detail,
        at:(alert.blockedSessionId && snapshot.sessions[alert.blockedSessionId]?.runtime?.submissionIssue?.at) ||
          (alert.entry?.sessionId && snapshot.sessions[alert.entry.sessionId]?.lastActivity) || '',
        ...(alert.blockedSessionId && {blockedSessionId:alert.blockedSessionId}),
        ...((alert.kind === 'permission' || alert.kind === 'question') && alert.entry?.sessionId && {requestSessionId:alert.entry.sessionId}),
        projectId,projectName,taskId:alert.taskId,itemId:alert.itemId,attentionId:alert.id });
    }
    for (const change of snapshot.noteWorkChanges ?? []) {
      const taskIds = [change.taskId,...change.relatedTaskIds];
      const targets = taskIds.flatMap(id=>sources.get(id) ?? []).filter(anchor=>change.noteIds.includes(anchor.noteId));
      add(targets,{id:JSON.stringify([projectId,'change',change.id]),kind:'分工',title:change.title,text:change.detail,
        at:change.at, projectId,projectName,taskId:change.taskId});
    }
    for (const anchor of byAnchor.values()) {
      anchor.receipts.sort((a,b)=>b.at.localeCompare(a.at) || a.id.localeCompare(b.id));
      const list=byNote.get(anchor.noteId) ?? [];
      list.push(anchor);byNote.set(anchor.noteId,list);
    }
  }
  for (const links of tasksByNote.values()) links.sort((a,b) => b.createdAt.localeCompare(a.createdAt));
  return {receipts: byNote, tasksByNote};
}

export function projectNoteReceipts(projects: Snapshot[], notes: KnowledgeNote[], now = Date.now()) {
  return projectNoteActivity(projects, notes, now).receipts;
}

// Confirmation may have happened outside the note, on another screen. It
// acknowledges that exact turn only. Keep the receipt available to map,
// agenda and history readers, even when this device never opened it.
export function isUnreadReceipt(row: NoteReceipt, read?: readonly string[] | ReadonlySet<string>) {
  if (row.silent || row.replyTurn?.confirmed || row.replyTurn?.discarded) return false;
  return !read || !('has' in read ? read.has(row.id) : read.includes(row.id));
}

export function unreadReceiptCount(anchors: ReceiptAnchor[] | undefined, read: readonly string[] = []) {
  const seen=new Set(read), ids=new Set<string>();
  for (const anchor of anchors ?? []) for (const r of anchor.receipts) if (isUnreadReceipt(r,seen)) ids.add(r.id);
  return ids.size;
}
