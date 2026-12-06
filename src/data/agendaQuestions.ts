import type { KnowledgeNote } from './knowledgeNotes';
import { dateInZone } from './timeline';
import type { Snapshot } from './types';

export interface AgendaQuestion {
  noteId: string;
  answerId: string;
  projectId: string;
  question: string;
  askedAt: number;
  answeredAt?: number;
}

export function agendaQuestionKey(row: AgendaQuestion) {
  return JSON.stringify([row.noteId, row.answerId]);
}

// The live request and the persisted reply share a logical ID even if the Agent retries a lookup.
let asking: AgendaQuestion[] = [];
const listeners = new Set<() => void>();
export const liveAgendaQuestions = () => asking;
export function observeAgendaQuestions(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export function setAgendaQuestion(row: AgendaQuestion, active: boolean) {
  const key = agendaQuestionKey(row);
  asking = asking.filter(item => agendaQuestionKey(item) !== key);
  if (active) asking.push(row);
  listeners.forEach(notify => notify());
}

export function projectAgendaQuestions(notes: KnowledgeNote[], projects: Snapshot[], live: AgendaQuestion[]) {
  const projectsById = new Set(projects.filter(p => !p.project.deletedAt).map(p => p.project.id));
  const rows = new Map<string, AgendaQuestion>();
  for (const row of live) if (projectsById.has(row.projectId)) rows.set(agendaQuestionKey(row), row);
  for (const note of notes) {
    if (note.archivedAt) continue;
    for (const answer of note.expansions ?? []) {
      const projectId = answer.discussionProjectId;
      if (!projectId || !projectsById.has(projectId) || !answer.answer.trim()) continue;
      const answeredAt = Date.parse(answer.at);
      if (!Number.isFinite(answeredAt)) continue;
      const started = Date.parse(answer.askedAt ?? '');
      const askedAt = Number.isFinite(started) && started <= answeredAt ? started : answeredAt;
      const row = { noteId: note.id, answerId: answer.id, projectId, question: answer.question, askedAt, answeredAt };
      rows.set(agendaQuestionKey(row), row);
    }
  }
  return [...rows.values()];
}

export function questionOnDay(row: AgendaQuestion, date: string, zone: string) {
  if (dateInZone(row.askedAt, zone) === date) return row.askedAt;
  if (row.answeredAt !== undefined && dateInZone(row.answeredAt, zone) === date) return row.answeredAt;
}
