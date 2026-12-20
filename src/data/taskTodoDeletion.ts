import type { KnowledgeLibrary } from './knowledgeNotes';
import { relatedScheduleIds } from './scheduleProgress';
import type { Snapshot, Task } from './types';

/** Only persisted (note, checkbox) pairs can own a reminder. Never match copied text or line numbers. */
export function pruneTaskTodos(library: KnowledgeLibrary, removed: Task[], retained: Snapshot[]) {
  const roots = new Map<string, Set<string>>();
  for (const task of removed) for (const {noteSource: ref} of task.inputs ?? []) {
    if (!ref?.todoId) continue;
    const ids = roots.get(ref.noteId) ?? new Set<string>();
    ids.add(ref.todoId);
    roots.set(ref.noteId, ids);
  }
  if (!roots.size) return false;

  const shared = new Map<string, Set<string>>();
  for (const snapshot of retained) for (const task of Object.values(snapshot.tasks)) {
    for (const {noteSource: ref} of task.inputs ?? []) {
      if (!ref?.todoId || !roots.has(ref.noteId)) continue;
      const ids = shared.get(ref.noteId) ?? new Set<string>();
      ids.add(ref.todoId);
      shared.set(ref.noteId, ids);
    }
  }
  let changed = false;
  for (const note of library.notes) {
    const ids = roots.get(note.id);
    if (!ids || !note.todos?.length) continue;
    const keep = shared.get(note.id);
    // Keep the parent chain of any follow-up still used by another task.
    if (keep) {
      const byId = new Map(note.todos.map(todo => [todo.id, todo]));
      for (const id of keep) {
        const parent = byId.get(id)?.follows?.parentId;
        if (parent) keep.add(parent);
        ids.delete(id);
      }
    }
    const remove = relatedScheduleIds(note.todos, ids);
    const deleted = note.todos.filter(todo => remove.has(todo.id));
    if (!deleted.length) continue;
    note.todos = note.todos.filter(todo => !remove.has(todo.id));
    const files = deleted.flatMap(todo => todo.outcome?.files?.map(file => file.id) ?? []);
    if (files.length) library.orphanedNoteFiles = [...new Set([...(library.orphanedNoteFiles ?? []), ...files])];
    changed = true;
  }
  return changed;
}
