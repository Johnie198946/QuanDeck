import {selectDeliverables,type ConversationFocus} from './projections/conversationMemory';
import { homeBoardCards } from './projections/homeBoardData';
import { buildProjectBriefs } from './projections/projectBriefs';
import type { KnowledgeNote } from './knowledgeNotes';
import { buildProjectRelayMemory, projectDiscussionRecords, agentProjectRecords } from './projectRelayMemory';
import { legacyNoteSources } from './noteTaskSource';
import { briefInsightInput } from './projectBriefInsight';
import type { Snapshot } from './types';

/** Rebuild the visible project from saved records. The renderer only sends its project and revision. */
function savedBrief(snapshot: Snapshot, notes: KnowledgeNote[]) {
  const now = Date.now();
  const projectId = snapshot.project.id;
  const legacy = legacyNoteSources([snapshot], notes);
  const referenced = new Set([...legacy.values()].map(source => source.noteId));
  for (const task of Object.values(snapshot.tasks)) {
    for (const input of task.inputs ?? []) if (input.noteSource) referenced.add(input.noteSource.noteId);
  }
  const linked = notes.filter(note => referenced.has(note.id) || note.projectQuotes?.some(quote => quote.projectId === projectId));
  const cards = homeBoardCards([snapshot], linked, legacy, now);
  return buildProjectBriefs([snapshot], cards, linked, now).briefs.find(row => row.id === projectId);
}

export function savedProjectBriefInput(snapshot: Snapshot, notes: KnowledgeNote[]) {
  return briefInsightInput(snapshot.project.id, savedBrief(snapshot, notes)?.evidence ?? []);
}

/** The question ranks a transient view only. It never rewrites the saved project index. */
export function savedProjectDiscussion(snapshot: Snapshot, notes: KnowledgeNote[], _query?: string, focus?:ConversationFocus) {
  const {id,name} = snapshot.project;
  const notebook = projectDiscussionRecords(id, notes, snapshot, focus);
  if(focus&&notebook.deliverables)notebook.deliverables=selectDeliverables(notebook.deliverables,focus);
  const memory = buildProjectRelayMemory(snapshot,id,notebook);
  const liveNoteIds = new Set(notes.filter(note => !note.archivedAt).map(note => note.id));
  const sourceNoteIds = [...new Set([
    ...(notebook.todoUpdates??[]).flatMap(row=>row.noteId?[row.noteId]:[]),
    ...(memory.ledger.recentNoteReplies ?? []).map(row=>row.sourceNoteId),
    ...(notebook.projectPlan?.sourceNoteIds ?? []),
    ...(notebook.savedFlights ?? []).flatMap(row=>row.noteId ? [row.noteId] : []),
    ...(notebook.analysis ? [notebook.analysis.noteId] : []),
    ...(notebook.deliverables??[]).map(row=>row.noteId),
    ...(notebook.conversations??[]).map(row=>row.noteId),
    ...(notebook.chat ?? []).map(row => row.noteId),
    ...notebook.quotes.map(row => row.noteId),
    ...notebook.discussions.flatMap(row => [row.noteId, ...(row.attachmentRefs ?? []).map(ref => ref.noteId),
      ...(row.references ?? []).flatMap(ref => ref.kind === 'passage' ? [ref.noteId] : [])]),
  ])].filter(id => liveNoteIds.has(id));
  return { id,name,...agentProjectRecords(memory),sourceNoteIds };
}
