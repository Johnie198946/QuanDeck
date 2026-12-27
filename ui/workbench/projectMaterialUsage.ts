import { collectionTaskReference,compactTaskExcerpt } from '../../src/data/taskBriefFields';
import type { KnowledgeLibrary, KnowledgeNote, FiledNoteQuote } from '../../src/data/knowledgeNotes';
import type { ChatNote } from '../../src/data/projectChatRecords';
import type { Snapshot, Task } from '../../src/data/types';
import { taskResultEntries } from '../../src/data/resultPresentation';
import { analysisNoteId } from './projectAnalysisNotes';
import { collectionTripSourceId, type ProjectCollectionItem } from './projectSpaceCollectionData';

export type MaterialUse = {kind:'task'|'note'|'guide';id:string;title:string;detail:string;itemId?:string};

function samePassage(text:string,note:KnowledgeNote,quote?:FiledNoteQuote) {
  if (!text.trim()) return false;
  if (quote) return [quote.text,quote.markdown].includes(text);
  return note.body.indexOf(text)!==-1 && note.body.indexOf(text)===note.body.lastIndexOf(text);
}

/** Reuse needs a stored reference to the excerpt, attachment or artifact. */
export function projectMaterialUsage(item:ProjectCollectionItem,snapshot:Snapshot,library:KnowledgeLibrary):MaterialUse[] {
  const used = new Map<string,MaterialUse>();
  const source = library.notes.find(note=>note.id===item.noteId && !note.archivedAt);
  const filed = source?.projectQuotes?.find(quote=>quote.projectId===snapshot.project.id && quote.id===item.quoteId);
  const fileIds = new Set(item.files?.map(file=>file.id));
  const cited = new Set<string>();
  if (item.source==='result' && item.taskId) {
    const result=taskResultEntries(snapshot,item.taskId,item.itemId??null).find(entry=>entry.record.id===item.sourceId);
    if (result?.artifactId) cited.add(result.artifactId);
  }
  const reference=collectionTaskReference(snapshot.project.id,item);
  function findInputUse(inputs:Task['inputs']) {
    for (const input of inputs ?? []) {
      if(input.materialRefs?.includes(reference.fingerprint)&&input.text.includes(reference.background))return '补充资料';
      const ref=input.noteSource;
      if (item.source==='note' && ref && source?.id===ref.noteId && (!filed || filed.lineIndex===ref.lineIndex)) {
        const text=ref.selection?.quote || input.text.slice(input.text.indexOf('\n')+1);
        if (text && (text===item.text || filed?.text===text) && samePassage(text,source,filed)) return '任务输入';
      }
      if ((!item.noteId || ref?.noteId===item.noteId) && input.attachments?.some(file=>fileIds.has(file.id))) return '任务引用附件';
      const origin=input.continuation;
      if (origin && ('sources' in origin ? origin.sources : [origin]).some(pin=>
        pin.projectId===snapshot.project.id && cited.has(pin.artifactId) &&
        snapshot.collaboration?.artifacts.some(artifact=>artifact.id===pin.artifactId && artifact.hash===pin.hash))) return '任务输入';
    }
  }
  for (const task of Object.values(snapshot.tasks)) {
    if (snapshot.collaboration?.tasks[task.id]?.archived) continue;
    const children=Object.values(snapshot.orchestrations?.[task.id]?.items ?? {});
    for (const owner of [task,...children]) {
      const itemId=owner===task ? undefined : owner.id;
      if (itemId && snapshot.collaboration?.tasks[task.id+'::'+itemId]?.archived) continue;
      const excerpt=!itemId && task.brief && [reference,reference.previous].some(ref=>
        task.brief?.preparation?.excerpts.some(row=>row.project===snapshot.project.id&&row.key===ref.fingerprint&&row.text===ref.background)||
        task.brief?.collectionFingerprint===ref.fingerprint&&task.brief.background.includes(ref.background)||
        task.brief?.materialRefs?.includes(ref.fingerprint)&&
        (task.brief.background.includes(ref.background)||task.brief.background.includes(compactTaskExcerpt(ref.background))));
      const detail=excerpt ? '任务背景' : findInputUse(owner.inputs);
      if (detail) used.set(JSON.stringify([task.id,itemId]),{kind:'task',id:task.id,itemId,title:owner.title,detail});
    }
  }
  for (const note of library.notes) {
    if (!source || note.archivedAt) continue;
    const linked=note.expansions.some(answer=>
      answer.attachmentRefs?.some(ref=>ref.noteId===source.id && fileIds.has(ref.fileId)) ||
      answer.memoryRefs?.some(ref=>{
        if (item.source!=='note' || ref.kind!=='passage' || ref.noteId!==source.id) return false;
        const body=ref.revision===source.revision ? source.body : source.history.find(version=>version.revision===ref.revision)?.body;
        if (body===undefined) return false;
        const excerpt=body.slice(ref.start,ref.end);
        return (excerpt===item.text || !!filed && (excerpt===filed.text || excerpt===filed.markdown)) &&
          (filed ? body.slice(0,ref.start).split('\n').length-1===filed.lineIndex : !!excerpt && body.indexOf(excerpt)===ref.start && body.lastIndexOf(excerpt)===ref.start);
      }));
    if (linked) used.set('note:'+note.id,{kind:'note',id:note.id,title:note.title,detail:'笔记问答引文'});
  }
  const owner=library.notes.find(note=>!note.archivedAt && note.id===analysisNoteId(snapshot.project.id)) as ChatNote|undefined;
  const plan=owner?.projectTripPlan;
  if (plan) {
    const sourceId=collectionTripSourceId(item.id);
    if ([...plan.ideas,...plan.days.flatMap(day=>day.items)].some(entry=>entry.sourceId===sourceId)) {
      used.set('plan',{kind:'guide',id:owner!.id,title:plan.title||snapshot.project.name,detail:'攻略笔记引用'});
    }
  }
  for (const bundle of Object.values(snapshot.integration?.bundles??{})) {
    const version=snapshot.integration?.versions.find(row=>row.id===bundle.publishedVersionId);
    if (version && version.sourcePins.some(pin=>cited.has(pin.artifactId) &&
        snapshot.collaboration?.artifacts.some(artifact=>artifact.id===pin.artifactId && artifact.hash===pin.artifactHash) &&
        version.sections.some(section=>section.sourceIds.includes(pin.artifactId)))) {
      used.set('version:'+version.id,{kind:'guide',id:version.id,title:version.title,detail:'已发布笔记来源'});
    }
  }
  return [...used.values()];
}
