import { inlineRouteMapBlock, insertInlineRouteMap } from '../../src/data/inlineRouteMap';
import type { ResultRoute } from '../../src/data/taskResultRoutes';
import { legacyNoteSources } from '../../src/data/noteTaskSource';
import { deliveryReview } from '../../src/data/deliveryReview';
import { mutateKnowledge, readKnowledge } from '../../src/data/knowledgeStore';
import { updateNote, type KnowledgeNote } from '../../src/data/knowledgeNotes';
import { sourceOwner } from '../../src/data/taskSourceDirectory';
import type { Snapshot } from '../../src/data/types';

export const isWritebackRequest = (text:string) =>
  /^(?:请(?:你)?\s*)?(?:把(?:这[一]?版|最新|当前)?(?:任务)?成果\s*)?(?:回写|写回|同步)(?:到)?(?:对应的?|原来的?|原)?(?:「帮你记」|帮你记|来源笔记|原笔记|笔记)(?:上|里|中)?[。！!]*$/u.test(text.trim());

export function writebackNotes(snapshot: Snapshot, taskId: string, itemId?: string, notes: KnowledgeNote[] = []) {
  const task = snapshot.tasks[taskId];
  const owner = sourceOwner(snapshot,taskId,itemId);
  const legacy = legacyNoteSources([snapshot],notes);
  const references = (inputs: NonNullable<typeof task.inputs>) => inputs.flatMap(input=>{
    const noteId = input.noteSource?.noteId ?? legacy.get(input.id)?.noteId;
    return noteId ? [noteId] : [];
  });
  const own = references(owner?.inputs ?? []);
  return [...new Set(own.length ? own : references(task?.inputs ?? []))];
}

export async function writeProjectResultToNote(snapshot: Snapshot, taskId: string, itemId?: string, noteId?: string) {
  const library = await readKnowledge();
  const targets = writebackNotes(snapshot,taskId,itemId,library.notes);
  if (!targets.length) throw Error('此任务没有关联来源笔记。请先从对应笔记发起任务。');
  if (!noteId && targets.length !== 1) throw Error('此任务关联多篇笔记，请先选定要写入的笔记。');
  const target = noteId ?? targets[0];
  if (!targets.includes(target)) throw Error('这篇笔记已不属于此任务。');
  const result = snapshot.collaboration?.artifacts.find(artifact => {
    const review = deliveryReview(snapshot,artifact.id);
    return review?.current && review.fresh && review.task.taskId===taskId &&
      review.task.workItemId===itemId && !!artifact.body.trim();
  });
  if (!result) throw Error('当前没有可写回的成果正文。请先提交成果，再写回原笔记。');
  const key=JSON.stringify([snapshot.project.id,result.id,result.hash]);
  const now=new Date().toISOString();
  const heading='## '+result.title.replace(/[\r\n]+/g,' ').trim();
  const status=deliveryReview(snapshot,result.id)?.accepted?'已验收':'候选成果';
  const body=result.body.replace(/!?\[([^\]\n]*)\]\(attachment:[\w-]+\)/g, '$1');
  let savedTitle='';
  await mutateKnowledge(library=>{
    const index=library.notes.findIndex(note=>note.id===target && !note.archivedAt);
    const note=library.notes[index];
    if (!note) throw Error('来源笔记已删除或归档。');
    savedTitle=note.title;
    if (note.projectWritebacks?.includes(key)) return;
    const content=[note.body.trimEnd(),heading,snapshot.project.name+' · '+status+' · v'+result.version,body.trim()].filter(Boolean).join('\n\n');
    library.notes[index]={...updateNote(note,{title:note.title,body:content},now),projectWritebacks:[...(note.projectWritebacks??[]),key]};
  },target);
  return savedTitle;
}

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
