import type { KnowledgeNote } from './knowledgeNotes';
import { dayBounds } from './timeline';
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
const cancelRequests = new Map<string, () => void>();
const listeners = new Set<() => void>();
export const liveAgendaQuestions = () => asking;
export function observeAgendaQuestions(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export function setAgendaQuestion(row: AgendaQuestion, active: boolean, cancel?: () => void) {
  const key = agendaQuestionKey(row);
  if (active && cancel) cancelRequests.set(key, cancel);
  else cancelRequests.delete(key);
  asking = asking.filter(item => agendaQuestionKey(item) !== key);
  if (active) asking.push(row);
  listeners.forEach(notify => notify());
}

export function cancelAgendaQuestion(row: AgendaQuestion) {
  const key = agendaQuestionKey(row);
  const cancel = cancelRequests.get(key);
  if (!cancel || !asking.includes(row)) throw Error('提问状态已变化，请重新选择');
  cancel();
  if (cancelRequests.has(key)) throw Error('回答正在保存，请稍后再试');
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
  const [start, end] = dayBounds(date, zone);
  if (row.askedAt >= start && row.askedAt < end) return row.askedAt;
  if (row.answeredAt !== undefined && row.answeredAt >= start && row.answeredAt < end) return row.answeredAt;
}
