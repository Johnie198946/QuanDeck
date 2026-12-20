import type { AgendaQuestion } from './agendaQuestions';
import type { AgendaEntry } from './agendaSchedule';
import type { BoardCard } from './projections/homeBoardData';

export type HomeDeletion = { title: string } & (
  | { kind: 'project'; projectId: string }
  | { kind: 'task'; projectId: string; taskId: string; fromAgenda?: true }
  | { kind: 'plan'; projectId: string; planId: string }
  | { kind: 'todo'; noteId: string; todoId: string; split?: boolean }
  | { kind: 'question'; question: AgendaQuestion }
);

export function boardDeletion(card: BoardCard): HomeDeletion | undefined {
  const { title, projectId, taskId, planId, noteId, todoId } = card;
  if (projectId && taskId) return { kind: 'task', title, projectId, taskId };
  if (projectId && planId) return { kind: 'plan', title, projectId, planId };
  if (noteId && todoId) return { kind: 'todo', title, noteId, todoId };
}

export function agendaDeletion(entry: AgendaEntry): HomeDeletion {
  // A task's own reminder represents that task. A meeting, subtask slot or
  // follow-up has its own identity and must never delete the parent task.
  const { title, linkedTask } = entry;
  if (linkedTask && !entry.calendarEvent && !entry.followup) {
    return { kind: 'task', title, projectId: linkedTask.project, taskId: linkedTask.task, fromAgenda: true };
  }
  if ('noteId' in entry) return { kind: 'todo', title, noteId: entry.noteId, todoId: entry.todoId, split: !!entry.splitStatus };
  return { kind: 'plan', title, projectId: entry.projectId, planId: entry.planId };
}

export function deletionLabel(target: HomeDeletion) {
  if (target.kind === 'project') return '项目';
  if (target.kind === 'task' && !target.fromAgenda) return '任务';
  if (target.kind === 'question') return '提问';
  return '日程';
}
