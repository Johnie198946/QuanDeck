import { inlineRouteMapBlock, insertInlineRouteMap } from '../../src/data/inlineRouteMap';
import type { ResultRoute } from '../../src/data/taskResultRoutes';
import { mutateKnowledge } from '../../src/data/knowledgeStore';
import { updateNote } from '../../src/data/knowledgeNotes';
import { sourceOwner } from '../../src/data/taskSourceDirectory';
import type { Snapshot } from '../../src/data/types';

export async function insertProjectRouteInNote(snapshot:Snapshot, taskId:string, itemId:string|undefined, routes:readonly ResultRoute[]) {
  const block=inlineRouteMapBlock(routes);
  const owner=sourceOwner(snapshot,taskId,itemId);
  const sourcesOf=(inputs:NonNullable<typeof owner>['inputs'])=>inputs?.flatMap(input=>{
    const source=input.noteSource;
    return source?.selection ? [source] : [];
  }) ?? [];
  const own=sourcesOf(owner?.inputs);
  const sources=own.length ? own : sourcesOf(snapshot.tasks[taskId]?.inputs);
  const distinct=[...new Map(sources.map(source=>[JSON.stringify([source.noteId,source.selection]),source])).values()];
  if (!distinct.length) throw Error('此任务没有可定位的原笔记选段。');
  if (distinct.length!==1) throw Error('此任务关联多个选段，请从目标选段单独派发后再插入。');
  const source=distinct[0];
  await mutateKnowledge(library=>{
    const note=library.notes.find(item=>item.id===source.noteId && !item.archivedAt);
    if (!note) throw Error('来源笔记已删除或归档。');
    const body=insertInlineRouteMap(note.body,source.selection!,block);
    if(body!==note.body) library.notes[library.notes.indexOf(note)]=updateNote(note,{title:note.title,body},new Date().toISOString());
  },source.noteId);
}
