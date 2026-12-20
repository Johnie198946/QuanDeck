declare module '*/schedule-cleanup.mjs' {
  type Library = import('../data/knowledgeNotes').KnowledgeLibrary;
  type Note = import('../data/knowledgeNotes').KnowledgeNote;
  type Task = import('../data/types').Task;
  type Snapshot = import('../data/types').Snapshot;
  export function relatedScheduleIds(rows: {id:string; follows?:{parentId:string}}[], roots: Iterable<string>): Set<string>;
  export function removeTodoRows(library: Library, note: Note, ids: Set<string>): boolean;
  export function pruneTaskTodos(library: Library, removed: Task[], retained: Snapshot[]): boolean;
  export function pruneWorkReferences(library: Library, removed: (projectId:string,taskId?:string,itemId?:string|null)=>boolean): boolean;
}
