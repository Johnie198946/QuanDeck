// Business continuity is determined by the owner and the lifecycle of the
// work. This timeout only evicts a warm process. Never use it to close a task.
export const idleConnectionMs = 90_000;

const isolated = new Set(['travel-ideas','idea-sources','flights','itinerary-draft',
  'itinerary-check','studio-intent','travel-consult']);

// Resolve from the admitted request and saved business records. Never infer
// ownership, completion or permission from a prompt, model answer or wall clock.
export function sessionMemory(input, parallel = false) {
  const thread = input.noteThread;
  if (input.kind === 'task-execution') {
    if (input.closed) return 'closed';
    if (input.retired) return 'retired';
    if (input.uncertain) return 'reconcile';
    return 'task';
  }
  if (thread?.temporary === true) return 'temporary';
  if (input.kind === 'note-picture-analysis' && thread?.channel === 'place-photo-match') return 'request';
  if (parallel || input.workspaceChat || input.kind === 'flight-lookup') return 'request';
  if (input.kind === 'project-chat') return 'project';
  if (input.kind !== 'note-question' || !thread?.noteId) return 'operation';
  if (input.agentRelay === true && (thread.scopedWriting === true || isolated.has(thread.channel)))
    return 'request';
  // An explicitly anchored reply may claim only its own predecessor.
  return thread.selectionSession ? 'note' : 'passage';
}
