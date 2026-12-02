import { blankNote } from '../../src/components/knowledge/noteDraft';
import { KNOWLEDGE_FILES, type KnowledgeLibrary } from '../../src/data/knowledgeNotes';
import { copyNoteDispatchFiles } from '../../src/data/noteDispatchPictures';
import { mutateKnowledge, readKnowledge } from '../../src/data/knowledgeStore';
import type { ChatNote } from '../../src/data/projectChatRecords';
import { taskResultEntries } from '../../src/data/resultPresentation';
import type { OutputAttachment, Snapshot } from '../../src/data/types';
import { applyTripSource, emptyTripPlan, referencedImageIds, urlImages, tripSourceFromTurn, type TripImage, type TripItem, type TripPlan, type TripSource, type TripTarget } from '../../src/data/tripPlan';
import { analysisNoteId } from './projectAnalysisNotes';

function projectNote(library:KnowledgeLibrary, projectId:string) {
  const id=analysisNoteId(projectId);
  return library.notes.find(note=>note.id===id && !note.archivedAt) as ChatNote | undefined;
}

export function readTripPlan(library:KnowledgeLibrary,projectId:string,projectName:string):TripPlan {
  return projectNote(library,projectId)?.projectTripPlan ?? emptyTripPlan(projectName);
}

export interface CollectedProjectSource extends TripSource {
  kind: 'chat' | 'result' | 'note';
  at: string;
  sourceNoteId?: string;
  quoteId?: string;
  taskId?: string;
  itemId?: string;
  outputId?: string;
  sourceId: string;
  files?: OutputAttachment[];
}

export function collectTripSources(library:KnowledgeLibrary,projectId:string,snapshot?:Snapshot):CollectedProjectSource[] {
  const note=projectNote(library,projectId);
  const ids=new Set(note?.projectCollectedReplies ?? []);
  const sources=new Map<string,CollectedProjectSource>();
  for (const turn of note?.projectAnalysisChat ?? []) {
    if (ids.has(turn.id) && turn.reply) sources.set(turn.id,{
      ...tripSourceFromTurn(turn,note?.projectCollectionNames?.[turn.id]),kind:'chat',at:turn.at,sourceId:turn.id,
      files:turn.materials?.flatMap(material=>material.kind==='link'?[]:[material.file]),
    });
  }
  if (snapshot?.project.id===projectId && [...ids].some(id=>id.startsWith('result:'))) {
    for (const task of Object.values(snapshot.tasks)) {
      for (const {record} of taskResultEntries(snapshot,task.id,null)) {
        const id='result:'+record.id;
        if (ids.has(id)) sources.set(id,{id,title:note?.projectCollectionNames?.[id] || record.title,text:record.text,
          kind:'result',at:record.at,files:record.attachments,sourceId:record.id,taskId:task.id,itemId:record.itemId,outputId:record.outputId,
          images:(record.attachments ?? []).filter(file=>file.type.startsWith('image/')).map(file=>({name:file.name,file}))});
      }
    }
  }
  const collected=[...ids].reverse().flatMap(id=>sources.get(id) ?? []);
  for (const sourceNote of library.notes) {
    if (sourceNote.archivedAt) continue;
    for (const quote of sourceNote.projectQuotes ?? []) {
      if (quote.projectId!==projectId) continue;
      const text=quote.markdown || quote.text;
      const referenced=referencedImageIds(text);
      const files=sourceNote.attachments.filter(file=>referenced.has(file.id));
      collected.push({id:'note:'+JSON.stringify([sourceNote.id,quote.id]),title:sourceNote.title || '笔记片段',text,
        kind:'note',at:quote.at,sourceNoteId:sourceNote.id,sourceId:quote.id,quoteId:quote.id,files,
        images:[...urlImages(text),...files.filter(file=>file.type.startsWith('image/')).map(file=>({name:file.name,file,storageId:KNOWLEDGE_FILES,noteId:sourceNote.id}))]});
    }
  }
  return collected;
}

async function changePlan(projectId:string,projectName:string,change:(current:TripPlan)=>TripPlan) {
  const library=await mutateKnowledge(library=>{
    const id=analysisNoteId(projectId);
    let note=library.notes.find(note=>note.id===id) as ChatNote | undefined;
    if (library.deletedNoteIds?.includes(id) || note?.archivedAt) throw Error('项目笔记已移除，请重新打开项目。');
    const current=note?.projectTripPlan ?? emptyTripPlan(projectName);
    const next=change(current);
    if (next===current) return;
    if (!note) {
      note={...blankNote(id),title:projectName+' · 项目分析'};
      library.notes.push(note);
    }
    // mutateKnowledge re-reads and reapplies the operation on each CAS retry.
    note.projectTripPlan={...next,revision:current.revision+1};
  });
  return readTripPlan(library,projectId,projectName);
}

// A filed paragraph grants access to its own inline pictures. Freeze their original
// bytes before committing the plan so deleting the source note cannot break it.
const pictureKey=(image:TripImage)=>JSON.stringify([image.noteId,image.file?.id]);
async function projectPictures(project:string,images:TripImage[]) {
  const copies=new Map<string,OutputAttachment>();
  const selected=images.filter(image=>image.noteId && image.file);
  if (!selected.length) return copies;
  const library=await readKnowledge();
  for (const image of selected) {
    const key=pictureKey(image);
    if (copies.has(key)) continue;
    const note=library.notes.find(note=>note.id===image.noteId && !note.archivedAt);
    const file=note?.attachments.find(file=>file.id===image.file!.id && file.type.startsWith('image/'));
    const shared=note?.projectQuotes?.some(quote=>quote.projectId===project && referencedImageIds(quote.markdown || quote.text).has(image.file!.id));
    if (!note || !file || !shared) throw Error('原笔记中的图片已移除或已取消归档，请重新选择素材。');
    const [copy]=await copyNoteDispatchFiles(project,note.id,[file]);
    copies.set(key,copy);
  }
  return copies;
}
function ownPictures(project:string,body:string,images:TripImage[],copies:Map<string,OutputAttachment>) {
  const renamed=new Map<string,string>();
  const owned=images.map(image=>{
    const file=copies.get(pictureKey(image));
    if (!file || !image.file) return image;
    renamed.set(image.file.id,file.id);
    return {name:image.name,file,storageId:project};
  });
  const markdown=body.replace(/(\]\(<?attachment:)([\w-]+)(>?\))/g,
    (match,open,id,close)=>renamed.has(id) ? open+renamed.get(id)+close : match);
  return {images:owned,body:markdown};
}

export async function saveTripPlan(projectId:string,projectName:string,draft:TripPlan):Promise<TripPlan> {
  const items=[...draft.ideas,...draft.days.flatMap(day=>day.items)];
  const copies=await projectPictures(projectId,items.flatMap(item=>item.images));
  function owned(item:TripItem):TripItem {
    return item.images.some(image=>copies.has(pictureKey(image))) ? {...item,...ownPictures(projectId,item.body,item.images,copies)} : item;
  }
  return changePlan(projectId,projectName,current=>{
    if (draft.revision!==current.revision) throw Error('行程已在其他窗口更新，你的编辑仍保留。请重新载入最新行程后再保存。');
    if (!draft.title.trim()) throw Error('请填写攻略名称。');
    if (!copies.size) return draft;
    return {...draft,ideas:draft.ideas.map(owned),days:draft.days.map(day=>({...day,items:day.items.map(owned)}))};
  });
}
export async function collectIntoTrip(projectId:string,projectName:string,source:TripSource,target:TripTarget):Promise<TripPlan> {
  const copies=await projectPictures(projectId,source.images);
  const owned=ownPictures(projectId,source.text,source.images,copies);
  return changePlan(projectId,projectName,current=>applyTripSource(current,{...source,text:owned.body,images:owned.images},target));
}
