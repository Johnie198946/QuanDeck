import type {Snapshot} from './types';
import type {CollaborationTask} from './collaboration';
import {hashText} from './contentHash';

export function taskInputs(s:Snapshot,t:CollaborationTask){
  const unit=t.workItemId?s.orchestrations?.[t.taskId]?.items[t.workItemId]:s.tasks[t.taskId];
  return unit?.inputs?.filter(i=>!i.autoReviewCheckpointId)??[];
}
export function inputStamp(i:ReturnType<typeof taskInputs>[number]){
  return hashText(JSON.stringify([i.id,i.at,i.text,i.noteSource?.noteId,i.noteSource?.lineIndex,
    i.noteSource?.selection?.quote,i.noteSource?.selection?.offset,i.noteSource?.answerRef?.id,
    i.attachments?.map(f=>[f.id,f.name,f.type,f.size,f.sha256]),i.sourceDirectory,i.referenceDirectory,
    i.resultReference,i.noteLogic,i.noteCustomTags]));
}
