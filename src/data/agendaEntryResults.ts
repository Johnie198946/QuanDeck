import type {AgendaEntry} from './agendaSchedule';
import {automaticReceiptRepair} from './automaticReceiptRepair';
import {deliveryPresentation, deliverySlotEntry} from './deliveryPresentation';
import type {KnowledgeNote, NoteSelection} from './knowledgeNotes';
import {isCommentReceipt, projectNoteReceipts, type NoteReceipt} from './noteReceipts';
import {noteTravelReplyFields} from './noteTravelContext';
import {currentRelayReply} from './relayReply';
import type {PresentedResult} from './resultPresentation';
import type {Snapshot} from './types';

export interface AgendaReply {
  receipt: NoteReceipt;
  note?: KnowledgeNote;
  project: Snapshot;
}
export interface AgendaSource {
  key: string;
  note: KnowledgeNote;
  quote: string;
  todoId?: string;
  lineIndex: number;
  selection?: NoteSelection;
}
export interface AgendaEntryResults {
  sources: AgendaSource[];
  replies: AgendaReply[];
}

function taskScope(entry: AgendaEntry, projects: Snapshot[]) {
  if ('projectId' in entry) {
    const project = projects.find(p => p.project.id === entry.projectId && !p.project.deletedAt);
    const plan = project?.plans.find(p => p.id === entry.planId);
    if (project && plan?.taskId && plan.taskId === entry.taskId && project.tasks[plan.taskId])
      return {project, taskId:plan.taskId, itemId:plan.workItemId};
    return;
  }
  // A note todo can share its wording or even its line with another task.
  // The dispatch's explicit todo identity connects this particular reminder.
  const matches = projects.filter(p => !p.project.deletedAt).flatMap(project =>
    Object.values(project.tasks).filter(task => !project.collaboration?.tasks[task.id]?.archived && task.inputs?.some(input =>
      input.noteSource?.noteId === entry.noteId && input.noteSource.todoId === entry.todoId))
      .map(task => ({project, taskId:task.id, itemId:undefined})));
  return matches.length === 1 ? matches[0] : undefined;
}

export function agendaEntryResults(entry: AgendaEntry, notes: KnowledgeNote[], projects: Snapshot[]): AgendaEntryResults {
  const sources: AgendaSource[] = [];
  const rows = new Map<string, AgendaReply>();
  const scope = taskScope(entry, projects);
  if ('noteId' in entry) {
    const note = notes.find(n => n.id === entry.noteId);
    const todo = note?.todos?.find(t => t.id === entry.todoId);
    if (note && todo) sources.push({key:entry.key, note, quote:todo.text, todoId:todo.id, lineIndex:todo.lineIndex});
  }
  if (!scope) return {sources, replies:[]};
  const {project, taskId, itemId} = scope;
  const task = project.tasks[taskId];
  const anchored = projectNoteReceipts([project], notes);
  let hasTaskAnchor = false;
  for (const note of notes) for (const anchor of anchored.get(note.id) ?? []) {
    if (!anchor.sources?.some(source => source.projectId === project.project.id && source.taskId === taskId)) continue;
    hasTaskAnchor = true;
    if (!itemId && !sources.some(s => s.note.id === note.id && s.quote === anchor.quote && s.lineIndex === anchor.lineIndex && (s.key === anchor.key || !!s.todoId)))
      sources.push({key:anchor.key, note, quote:anchor.quote, lineIndex:anchor.lineIndex, selection:anchor.selection});
    for (const receipt of anchor.receipts) {
      if (receipt.projectId !== project.project.id || receipt.taskId !== taskId || receipt.itemId !== itemId ||
          !isCommentReceipt(receipt) || receipt.silent || rows.has(receipt.id)) continue;
      rows.set(receipt.id, {receipt, note, project});
    }
  }

  // A project-only task may never have been written back to a note. Use the
  // same scoped delivery records the project readers use, including file-only work.
  if (!rows.size && (!hasTaskAnchor || itemId)) {
    const repairSessions = new Set<string>();
    const deliveries = deliveryPresentation(project, {taskId, workItemId:itemId});
    const add = (result?: PresentedResult | null) => {
      if (!result || result.record.itemId !== itemId) return;
      const repair = automaticReceiptRepair(project, result.artifactId);
      if (repair && repair.state !== 'needs_help') {
        repairSessions.add(repair.target.sessionId);
        return;
      }
      const {record} = result;
      const id = JSON.stringify([project.project.id, taskId, 'result', record.id, record.at]);
      if (rows.has(id)) return;
      rows.set(id, {project, receipt:{id, kind:'成果', title:record.title, text:record.text,
        at:record.at, projectId:project.project.id, projectName:project.project.name, taskId, itemId, entry:result}});
    };
    for (const slot of deliveries.slots) add(deliverySlotEntry(project, slot));
    for (const row of deliveries.history) add(row.entry);

    const reply = currentRelayReply(project, taskId, itemId);
    if (reply && !repairSessions.has(reply.session.id) && ![...rows.values()].some(row => row.receipt.entry?.sessionId === reply.session.id &&
      (row.receipt.entry.record.replyRoundId === reply.round.id || row.receipt.text === reply.round.reply))) {
      const {session, round} = reply;
      const runtime = session.runtime!;
      const id = JSON.stringify([project.project.id, taskId, 'reply', session.id, round.id]);
      rows.set(id, {project, receipt:{id, kind:'回复', title:task.title, text:round.reply, at:round.at,
        projectId:project.project.id, projectName:project.project.name, taskId, itemId,
        replyTurn:{sessionId:session.id, runId:runtime.runId!, roundId:round.id, confirmed:reply.confirmed},
        ...noteTravelReplyFields(task, session, runtime, round)}});
    }
  }
  const replies = [...rows.values()].sort((a,b) => Date.parse(b.receipt.at) - Date.parse(a.receipt.at) ||
    a.receipt.id.localeCompare(b.receipt.id));
  return {sources, replies};
}
