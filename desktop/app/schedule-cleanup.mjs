// Pure functions shared by the note writer and the desktop's offline backup scrubber.
// Only a stable (note, todo) or (project, task, item) identity establishes ownership.
export function relatedScheduleIds(rows, roots) {
  const ids = new Set(roots);
  const children = new Map();
  for (const row of rows) if (row.follows) {
    const parent = row.follows.parentId;
    const list = children.get(parent) ?? [];
    list.push(row.id);
    children.set(parent, list);
  }
  for (const id of ids) for (const child of children.get(id) ?? []) ids.add(child);
  return ids;
}

const scheduleId = /^schedule-note-(\d{4}-\d\d-\d\d)-.+/;
const containerFields = new Set(['id','title','body','createdAt','updatedAt','revision','todos','changes','attachments','history','expansions']);

// Schedules entered directly on Home create backing lines. A checkbox added to
// a normal note is only an annotation. Never edit that author's original text.
function clearScheduleLines(library, note, deleted) {
  const date = scheduleId.exec(note.id)?.[1];
  if (!date || !note.body) return;
  const lines = note.body.split('\n');
  const indices = new Set();
  const retained = new Set(note.todos.map(row => row.lineIndex));
  const additions = new Set();
  for (const todo of deleted) {
    const index = todo.lineIndex;
    if (todo.follows || retained.has(index) || !lines[index]) continue;
    const line = lines[index];
    const added = note.changes?.find(change => change.field === '正文' && !change.editVisit &&
      !change.before && change.at === todo.createdAt && change.after?.trim() === line.trim());
    // Older versions only stored the creation instant and the generated line.
    if (todo.scheduleLine !== undefined ? line !== todo.scheduleLine :
        !todo.createdAt || line.trim() !== todo.text || (todo.createdAt !== note.createdAt && !added)) continue;
    indices.add(index);
    if (added) additions.add(added);
    if (lines[index + 1] === '') indices.add(index + 1);
    else if (lines[index - 1] === '') indices.add(index - 1);
  }
  if (!indices.size) return;
  const positions = new Map(), kept = [];
  for (const [index, line] of lines.entries()) if (!indices.has(index)) {
    positions.set(index, kept.length);
    kept.push(line);
  }
  note.body = kept.join('\n');
  for (const row of [...note.todos, ...(note.projectQuotes ?? [])]) {
    if (positions.has(row.lineIndex)) row.lineIndex = positions.get(row.lineIndex);
  }
  if (additions.size) note.changes = note.changes.filter(change => !additions.has(change));
  note.revision++;
  // No wall clock here. Backup verification must derive the exact same bytes.
  // Only discard a completely empty system-created container. Keep annotations,
  // renamed notebooks, attachments, graph membership and user-authored revisions.
  if (!note.body.trim() && !note.todos.length && note.title === '日程待办 · ' + date &&
      !note.attachments?.length && !note.expansions?.length && !note.history?.length && !note.changes?.length &&
      !Object.keys(note).some(key => !containerFields.has(key)) &&
      !library.manualGraphLinks?.some(pair => pair.includes(note.id))) {
    library.notes = library.notes.filter(n => n !== note);
    if (!(library.deletedNoteIds ??= []).includes(note.id)) library.deletedNoteIds.push(note.id);
  }
}

export function removeTodoRows(library, note, ids) {
  const deleted = note.todos?.filter(row => ids.has(row.id));
  if (!deleted?.length) return false;
  note.todos = note.todos.filter(row => !ids.has(row.id));
  const files = deleted.flatMap(row => row.outcome?.files?.map(file => file.id) ?? []);
  if (files.length) library.orphanedNoteFiles = [...new Set([...(library.orphanedNoteFiles ?? []), ...files])];
  clearScheduleLines(library, note, deleted);
  for (const n of library.notes) for (const row of n.todos ?? []) {
    const refs = row.outcome?.usedBy;
    if (refs?.some(ref => ref.noteId === note.id && ids.has(ref.todoId)))
      row.outcome.usedBy = refs.filter(ref => ref.noteId !== note.id || !ids.has(ref.todoId));
  }
  return true;
}

function collectSources(tasks) {
  const result = new Map();
  for (const task of tasks) for (const {noteSource: ref} of task.inputs ?? []) {
    if (!ref?.todoId) continue;
    const ids = result.get(ref.noteId) ?? new Set();
    ids.add(ref.todoId);
    result.set(ref.noteId, ids);
  }
  return result;
}

export function pruneTaskTodos(library, removed, retained) {
  const roots = collectSources(removed);
  if (!roots.size) return false;
  const shared = collectSources(retained.flatMap(snapshot => Object.values(snapshot.tasks ?? {})));
  let changed = false;
  for (const note of library.notes ?? []) {
    const ids = roots.get(note.id);
    if (!ids || !note.todos?.length) continue;
    const keep = shared.get(note.id);
    // A follow-up owned by a second task needs its full parent chain.
    if (keep) {
      const byId = new Map(note.todos.map(todo => [todo.id, todo]));
      for (const id of keep) {
        const parent = byId.get(id)?.follows?.parentId;
        if (parent) keep.add(parent);
        ids.delete(id);
      }
    }
    if (ids.size && removeTodoRows(library, note, relatedScheduleIds(note.todos, ids))) changed = true;
  }
  return changed;
}

// A filed personal result/quotation remains personal. Remove its stale navigation
// targets and restrictions so it can be filed again without reviving a deleted scope.
export function pruneWorkReferences(library, removed) {
  let changed = false;
  function unlink(object, field) {
    if (object?.[field] !== undefined) { delete object[field]; changed = true; }
  }
  for (const note of library.notes ?? []) {
    if (note.relatedWork?.length) {
      const retained=note.relatedWork.filter(link=>!link.project||!removed(link.project,link.task));
      if (!retained.length) unlink(note,'relatedWork');
      else if (retained.length!==note.relatedWork.length) {note.relatedWork=retained;changed=true;}
    }
    for (const row of note.todos ?? []) {
      const outcome = row.outcome;
      if (outcome?.projectId && removed(outcome.projectId)) unlink(outcome, 'projectId');
      const refs = outcome?.usedBy;
      if (!refs?.length) continue;
      const next = refs.filter(ref => !ref.projectId || !removed(ref.projectId, ref.taskId, ref.itemId));
      if (next.length !== refs.length) { outcome.usedBy = next; changed = true; }
    }
    for (const record of note.records ?? []) {
      if (record.project?.id && removed(record.project.id)) unlink(record, 'project');
    }
    for (const entry of [...(note.records ?? []), ...(note.expansions ?? []), ...(note.removedFollowUps ?? []).map(row => row.answer)]) {
      if (entry.discussionProjectId && removed(entry.discussionProjectId)) {
        unlink(entry, 'discussionProjectId');
        unlink(entry, 'discussionProjectName');
      }
      if (entry.noteProjectChoice && removed(entry.noteProjectChoice)) unlink(entry, 'noteProjectChoice');
      const source = entry.receiptSource;
      if (source && removed(source.projectId, source.taskId)) unlink(entry, 'receiptSource');
    }
    for (const parts of Object.values(note.projectTaskBriefs ?? {})) for (const part of Object.values(parts)) {
      if (!part?.refs?.length) continue;
      const refs = part.refs.filter(ref => !removed(ref.project, ref.task, ref.item));
      if (refs.length !== part.refs.length) { part.refs = refs; part.version++; changed = true; }
    }
  }
  return changed;
}
