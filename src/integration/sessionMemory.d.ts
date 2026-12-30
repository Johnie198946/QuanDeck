declare module '*/session-memory.mjs' {
  export function sessionMemory(input: {
    kind:'task-execution'; closed:boolean; retired:boolean; uncertain:boolean;
  }):'closed'|'retired'|'reconcile'|'task';
}
