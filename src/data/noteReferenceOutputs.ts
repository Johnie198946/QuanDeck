import { hashText } from './contentHash';
import { parseDiscussionResponse } from './discussionPresentation';
import type { KnowledgeNote } from './knowledgeNotes';
import type { Snapshot } from './types';

/** Text explicitly shared by the user; it is reference material, never proof of acceptance. */
export interface NoteReferenceOutput {
  id: string;
  kind: 'note' | 'reply' | 'output';
  title: string;
  source: string;
  at: string;
  body: string;
  hash: string;
}

export function noteReferenceOutputs(notes: KnowledgeNote[], sourceNoteId: string, target: Snapshot, projects: Snapshot[]): NoteReferenceOutput[] {
  const outputs: NoteReferenceOutput[] = [];
  function add(kind: NoteReferenceOutput['kind'], keys: string[], title: string, source: string, at: string, body: string) {
    if (body.trim()) outputs.push({id:kind + ':' + JSON.stringify(keys), kind, title, source, at, body, hash:hashText(body)});
  }
  for (const note of notes) {
    if (note.archivedAt) continue;
    for (const answer of note.expansions) {
      if (note.id !== sourceNoteId && answer.discussionProjectId !== target.project.id) continue;
      add('note', [note.id,answer.id], answer.question, note.title, answer.at, answer.answer);
    }
  }
  for (const project of [target, ...projects.filter(row => row.project.id !== target.project.id)]) {
    if (project.project.deletedAt) continue;
    const sameProject = project.project.id === target.project.id;
    const eligible = (taskId: string) => {
      const task = project.tasks[taskId];
      return task && (sameProject || task.inputs?.some(input => input.noteSource?.noteId === sourceNoteId));
    };
    const artifacts = project.collaboration?.artifacts ?? [];
    const registered = new Set(artifacts.map(artifact => artifact.key + '\n' + artifact.body));
    if (!sameProject) for (const artifact of artifacts) {
      const taskId = project.collaboration?.tasks[artifact.key]?.taskId;
      if (taskId && eligible(taskId) && hashText(artifact.body) === artifact.hash) {
        add('output', [project.project.id,artifact.id], artifact.title, project.project.name + ' · ' + project.tasks[taskId].title, artifact.createdAt, artifact.body);
      }
    }
    for (const output of Object.values(project.outputs ?? {})) {
      const key = output.taskId + (output.workItemId ? '::' + output.workItemId : '');
      if (eligible(output.taskId) && !registered.has(key + '\n' + output.body))
        add('output', [project.project.id,output.id], output.title, project.project.name + ' · ' + project.tasks[output.taskId].title, output.updatedAt, output.body);
    }
    for (const session of Object.values(project.sessions)) {
      const taskId = session.taskId;
      if (!taskId || !eligible(taskId) || session.linkedAsHistory ||
          (session.runtime && (session.runtime.projectId !== project.project.id || session.runtime.taskId !== taskId))) continue;
      const task = project.tasks[taskId];
      const key = taskId + (session.runtime?.workItemId ? '::' + session.runtime.workItemId : '');
      for (const round of session.rounds) {
        const reply = parseDiscussionResponse(round.reply);
        const discussion = reply.conclusion;
        const body = discussion ? [reply.content, discussion.summary, ...discussion.proposals, ...discussion.questions,
          ...discussion.cards.map(card => card.title + '\n' + card.body)].filter(Boolean).join('\n\n') : reply.content;
        if (!registered.has(key + '\n' + body))
          add('reply', [project.project.id,session.id,round.id], reply.submission?.title || task.title, project.project.name + ' · ' + session.agentId, round.at, body);
      }
    }
  }
  return outputs;
}

export function frozenTextReferences(value?: NoteReferenceOutput[]) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || new Set(value.map(row => row?.id)).size !== value.length) throw Error('所选文字引用重复或已变化。');
  return value.map(row => {
    if (!row || !['note','reply','output'].includes(row.kind) ||
        ![row.id,row.title,row.source,row.at,row.body].every(field => typeof field === 'string') ||
        !row.id.startsWith(row.kind + ':') || !row.body.trim() || row.hash !== hashText(row.body))
      throw Error('引用正文已变化，请重新选择。');
    return {id:row.id,kind:row.kind,title:row.title,source:row.source,at:row.at,body:row.body,hash:row.hash};
  }).sort((a,b) => a.id.localeCompare(b.id));
}

export function textReferencePrompt(rows?: NoteReferenceOutput[]) {
  return frozenTextReferences(rows).map(row => [
    '用户选定的参考正文 · ' + row.source + ' · ' + row.at,
    row.title, row.body
  ].join('\n')).join('\n\n');
}
