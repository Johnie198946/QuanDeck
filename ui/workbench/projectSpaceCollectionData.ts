import { emptyCollectionIndex, isProjectCollectionIndex, mergeMembership, type CollectionFolder, type CollectionIcon, type CollectionTag, type ProjectCollectionIndex, type TagColor } from '../../src/data/projectCollectionIndex';
import { blankNote } from '../../src/components/knowledge/noteDraft';
import { KNOWLEDGE_FILES, type KnowledgeLibrary, type KnowledgeNote, type NoteRecord } from '../../src/data/knowledgeNotes';
import { mutateKnowledge, readKnowledge } from '../../src/data/knowledgeStore';
import type { OutputAttachment, Snapshot } from '../../src/data/types';
import { removeOutputFile, saveOutputFile } from '../../src/data/outputFiles';
import type { MaterialFile } from '../../src/data/projections/outcomeMaterials';
import {urlImages, type TripSource} from '../../src/data/tripPlan';
import {collectMapPhoto} from '../../src/data/maps/tripCoverPhotos';
import {pickedPoint} from '../../src/data/maps/routeEditing';
import {fieldLocation} from '../../src/data/maps/tripWhere';
import type {ReadingPlace} from '../../src/data/maps/readingPlace';
import {travelMapsUrl} from '../../src/data/travelRoute';
import {clipMapTitle} from '../../src/data/maps/tripClipGeography';
import { analysisNoteId } from '../../src/data/projectAnalysisIdentity';
import { getProjectSpaceCollection, type CollectionSource, type ProjectCollectionItem } from '../../src/data/projections/projectSpaceCollection';
export { getProjectSpaceCollection, type CollectionSource, type ProjectCollectionItem } from '../../src/data/projections/projectSpaceCollection';
import { collectTripBatch } from './tripPlanStore';

export const collectionSourceLabels = {
  project:'项目内创建', note:'帮你记', chat:'项目对话', result:'任务交付',
} satisfies Record<CollectionSource,string>;

// Older saved quotes and replies already have a trip source ID. The collection
// list prefixes those with "saved:"; record IDs are already unique and stable.
export function collectionTripSourceId(id:string) {
  return id.startsWith('saved:') ? id.slice('saved:'.length) : id;
}

// Flight cards are already in the outcome or trip. Adding their text again
// would create a second, non-interactive copy in the list of places to visit.
export function isTripMaterial(item:ProjectCollectionItem) {
  return !item.projectFile && !item.flight && (item.text.trim() || item.files?.some(file=>file.type.startsWith('image/')));
}

export function collectionTripSource(item:ProjectCollectionItem):TripSource {
  const images=(item.files??[]).filter(file=>file.type.startsWith('image/')).map(file=>({
    name:file.name,file,...(item.noteId && {noteId:item.noteId,storageId:KNOWLEDGE_FILES}),
  }));
  const title=item.tripMap && clipMapTitle(item.tripMap);
  return {id:collectionTripSourceId(item.id),title:title||item.title,text:item.text,
    ...(item.tripMap && {map:item.tripMap,originalTitle:item.title}),
    images:[...images,...urlImages(item.text),...item.tripPictures??[]]};

}

export async function addCollectionToTrip(snapshot:Snapshot,ids:string[],dayId?:string) {
  const {project}=snapshot;
  const items=getProjectSpaceCollection(await readKnowledge(),project.id,snapshot);
  const byId=new Map(items.map(item=>[item.id,item]));
  const sources=Array.from(new Set(ids),id=>{
    const item=byId.get(id);
    if(!item)throw Error('有收藏已被移除，请重新选择。');
    if(item.flight)throw Error('已收藏的航班已在成果笔记中。');
    return collectionTripSource(item);
  });
  if(!sources.length)throw Error('请先选择要加入攻略的收藏。');
  return collectTripBatch(project.id,project.name,sources,dayId ? {dayId} : 'ideas');
}

export function collectionFile(projectId:string,item:ProjectCollectionItem,file:OutputAttachment):MaterialFile {
  if (item.noteId) return {storage:KNOWLEDGE_FILES,noteId:item.noteId,file};
  const owner=item.projectFile ? {kind:'project' as const} : item.source==='chat' ? {kind:'message' as const,id:item.sourceId}
    : item.taskId ? {kind:'result' as const,taskId:item.taskId,itemId:item.itemId,id:item.sourceId} : undefined;
  return {storage:projectId,owner,outputId:item.outputId,file};
}

const emptyIndex=emptyCollectionIndex();
export function projectCollectionIndex(library:KnowledgeLibrary,projectId:string):ProjectCollectionIndex {
  const note=library.notes.find(note=>note.id===analysisNoteId(projectId) && !note.archivedAt);
  return isProjectCollectionIndex(note?.projectCollectionIndex) ? note.projectCollectionIndex : emptyIndex;
}

function changeCollection(project:Snapshot['project'],edit:(note:KnowledgeNote)=>void) {
  const ownerId=analysisNoteId(project.id);
  return mutateKnowledge(library=>{
    let note=library.notes.find(entry=>entry.id===ownerId);
    if (note?.archivedAt || library.deletedNoteIds?.includes(ownerId)) throw Error('项目笔记已移除，无法保存资料。');
    if (!note) {
      note={...blankNote(ownerId),title:project.name+' · 项目分析'};
      library.notes.push(note);
    }
    edit(note);
  },ownerId);
}
function editableIndex(note:KnowledgeNote) {
  const index=note.projectCollectionIndex??=emptyCollectionIndex();
  if(!isProjectCollectionIndex(index))throw Error('无法识别此项目的收藏夹设置，请保留原始数据。');
  return index;
}

type SaveEntry = {initialItemId?:string;original?:CollectionFolder|CollectionTag;kind:'folder'|'tag';name:string;icon:CollectionIcon;color:TagColor;id?:string;tagIds:string[];beforeTagIds:string[]};
export function saveCollectionEntry(project:Snapshot['project'],input:SaveEntry) {
  const name=input.name.trim(),id=input.id ?? crypto.randomUUID();
  if(!name)throw Error('请填写名称。');
  return changeCollection(project,note=>{
    const index=editableIndex(note);
    const entries:(CollectionFolder|CollectionTag)[]=input.kind==='folder'?index.folders:index.tags;
    const current=entries.find(entry=>entry.id===id);
    if(input.id && !current)throw Error('此项目条目已被移除。');
    const nextName=current&&input.original?.name===name ? current.name : name;
    const nextIcon=current&&input.original?.icon===input.icon ? current.icon : input.icon;
    if(entries.some(entry=>entry.id!==id && entry.name.toLocaleLowerCase()===nextName.toLocaleLowerCase()))throw Error('这个名称已在使用。');
    if(input.kind==='folder'){
      const folder=index.folders.find(entry=>entry.id===id);
      const tagIds=mergeMembership(folder?.tagIds??[],input.beforeTagIds,input.tagIds).filter(key=>index.tags.some(tag=>tag.id===key));
      if(folder)Object.assign(folder,{name:nextName,icon:nextIcon,tagIds});
      else index.folders.push({id,name,icon:input.icon,tagIds,itemIds:input.initialItemId?[input.initialItemId]:[]});
    }else if(current && 'color' in current){
      const color=input.original && 'color' in input.original && input.original.color===input.color ? current.color : input.color;
      Object.assign(current,{name:nextName,icon:nextIcon,color});
    }
    else index.tags.push({id,name,icon:input.icon,color:input.color});
  });
}

export interface MaterialMembership {folders:string[];tags:string[]}
export function materialMembership(index:ProjectCollectionIndex,itemId:string):MaterialMembership {
  return {folders:index.folders.filter(row=>row.itemIds.includes(itemId)).map(row=>row.id),tags:index.itemTags[itemId]??[]};
}
export function fileCollectionMaterial(project:Snapshot['project'],itemId:string,before:MaterialMembership,after:MaterialMembership) {
  return changeCollection(project,note=>{
    const index=editableIndex(note);
    for(const folder of index.folders){
      const included=after.folders.includes(folder.id);
      if(before.folders.includes(folder.id)===included)continue;
      folder.itemIds=included ? [...new Set([...folder.itemIds,itemId])] : folder.itemIds.filter(key=>key!==itemId);
    }
    const tags=mergeMembership(index.itemTags[itemId]??[],before.tags,after.tags).filter(key=>index.tags.some(tag=>tag.id===key));
    if(tags.length)index.itemTags[itemId]=tags;else delete index.itemTags[itemId];
  });
}

export function fileFolderMaterials(project:Snapshot['project'],folderId:string,before:string[],after:string[]) {
  return changeCollection(project,note=>{
    const folder=editableIndex(note).folders.find(row=>row.id===folderId);
    if(!folder)throw Error('收藏夹已被移除。');
    folder.itemIds=mergeMembership(folder.itemIds,before,after);
  });
}

function storeRecords(project:Snapshot['project'],records:NoteRecord[],folderId?:string,existing:string[]=[]) {
  return changeCollection(project,note=>{
    if(folderId){
      const folder=editableIndex(note).folders.find(row=>row.id===folderId);
      if(!folder)throw Error('目标收藏夹已被移除。');
      folder.itemIds=[...new Set([...folder.itemIds,...existing,...records.map(record=>'record:'+JSON.stringify([note.id,record.id]))])];
    }
    const saved=note.records??=[];
    const ids=new Set(saved.map(record=>record.id));
    saved.unshift(...records.filter(record=>!ids.has(record.id)));
  });
}

function newRecord(project:Snapshot['project'],title:string,body:string):NoteRecord {
  return {id:crypto.randomUUID(),title,body,createdAt:new Date().toISOString(),
    origin:'project',project:{id:project.id,name:project.name}};
}

export function addProjectReceiptRecord(project:Snapshot['project'],id:string,title:string,body:string,
  source:Pick<NonNullable<NoteRecord['receiptSource']>,'receiptId'|'projectId'|'taskId'>) {
  if(!body.trim())throw Error('没有可以收藏的内容。');
  // Store the entire selected card, not the unrelated text surrounding it in the reply.
  return storeRecords(project,[{...newRecord(project,title.trim(),body.trim()),id,
    receiptSource:{...source,quote:body.trim(),offset:0}}]);
}

export function addTravelMapRecord(project:Snapshot['project'],record:NoteRecord,sourceNoteId?:string) {
  if(record.project?.id!==project.id||!record.tripMap)throw Error('所选项目或地图已变化。');
  if(!sourceNoteId)return storeRecords(project,[{...record,origin:'project'}]);
  return mutateKnowledge(library=>{
    const note=library.notes.find(n=>n.id===sourceNoteId&&!n.archivedAt);
    if(!note)throw Error('来源笔记已移除，请重新打开。');
    const records=note.records??=[];
    if(!records.some(r=>r.id===record.id))records.unshift(record);
  },sourceNoteId);
}

export async function addProjectCollectionRecord(project:Snapshot['project'],title:string,body:string,folderId?:string,selection?:ReadingPlace) {
  const text=body.trim();
  if (!text) throw Error('请填写资料内容。');
  const record=newRecord(project,title.trim() || text.split('\n')[0].slice(0,100),text);
  const chosen=selection&&fieldLocation(selection);
  if(chosen){
    const from=pickedPoint(chosen);
    if(travelMapsUrl(from)===text.split('\n')[0].trim())record.tripMap={from,mode:'walking'};
  }
  const saved=await storeRecords(project,[record],folderId);
  if(!record.tripMap||(!chosen?.personalPin&&!chosen?.catalogPhoto))collectMapPhoto(text,record.tripMap,record.title);
  return saved;
}

export async function uploadProjectCollectionFiles(project:Snapshot['project'],files:File[],onProgress?:(done:number)=>void,folderId?:string) {
  if (!files.length) throw Error('请选择文件。');
  const records:NoteRecord[]=[];
  const owner=analysisNoteId(project.id);
  const saved=(await readKnowledge()).notes.find(note=>note.id===owner&&!note.archivedAt);
  const idOf=(record:NoteRecord)=>'record:'+JSON.stringify([owner,record.id]);
  const known=[
    // An earlier filing may already be tagged. Prefer the visible record
    // when an older project also has a copy at its root.
    ...(saved?.records??[]).flatMap(row=>row.project?.id===project.id&&row.origin==='project'&&
      !row.body.trim()&&row.attachments?.length===1?[{id:idOf(row),file:row.attachments[0]}]:[]),
    ...(project.attachments??[]).map(file=>({id:'attachment:'+file.id,file})),
  ];
  const ids=new Set<string>();
  let processed=0;
  try {
    for (const file of files) {
      const possible=known.filter(row=>row.file.name===file.name&&row.file.size===file.size&&row.file.sha256);
      let match;
      if(possible.length){
        const bytes=await crypto.subtle.digest('SHA-256',await file.arrayBuffer());
        const digest=Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('');
        match=possible.find(row=>row.file.sha256===digest);
      }
      if(match)ids.add(match.id);
      else {
        const stored=await saveOutputFile(KNOWLEDGE_FILES,file);
        const record={...newRecord(project,file.name,''),attachments:[stored]};
        records.push(record);
        ids.add(idOf(record));
        known.push({id:idOf(record),file:stored});
      }
      onProgress?.(++processed);
    }
    if(records.length||folderId)await storeRecords(project,records,folderId,[...ids]);
    return [...ids];
  } catch (cause) {
    if (records.length) {
      // A desktop write may have succeeded before its acknowledgement was lost.
      // Remove only byte handles that the authoritative library does not own.
      const latest=await readKnowledge().catch(()=>undefined);
      if (latest) {
        const retained=new Set(latest.notes.flatMap(note=>note.records?.map(record=>record.id) ?? []));
        if (processed===files.length && records.every(record=>retained.has(record.id))) return [...ids];
        await Promise.allSettled(records.filter(record=>!retained.has(record.id)).map(record=>
          removeOutputFile(KNOWLEDGE_FILES,record.attachments![0].id)));
      }
    }
    throw cause;
  }
}

/** Removing a collection entry detaches its project filing. Source notes, replies and their files remain available. */
export function removeCollectionMaterial(project:Snapshot['project'],item:ProjectCollectionItem) {
  if(item.projectFile)throw Error('请在项目设置中管理项目原件。');
  if(item.flight)throw Error('请在成果笔记中管理收藏的航班。');
  const ownerId=analysisNoteId(project.id);
  return mutateKnowledge(library=>{
    const owner=library.notes.find(note=>note.id===ownerId && !note.archivedAt);
    if(library.deletedNoteIds?.includes(ownerId))throw Error('项目笔记已移除。');
    if(item.recordId || item.quoteId) {
      const source=library.notes.find(note=>note.id===item.noteId && !note.archivedAt);
      const record=source?.records?.find(row=>row.id===item.recordId && row.project?.id===project.id);
      if(record)delete record.project;
      if(source && item.quoteId)source.projectQuotes=source.projectQuotes?.filter(quote=>!(quote.id===item.quoteId && quote.projectId===project.id));
    } else if(owner && (item.source==='chat'||item.source==='result')) {
      const chat=owner as import('../../src/data/projectChatRecords').ChatNote;
      const id=item.source==='result'?'result:'+item.sourceId:item.sourceId;
      chat.projectCollectedReplies=chat.projectCollectedReplies?.filter(key=>key!==id);
      if(chat.projectCollectionTimes)delete chat.projectCollectionTimes[id];
      if(chat.projectCollectionNames)delete chat.projectCollectionNames[id];
    }
    if(owner?.projectCollectionIndex){
      const index=editableIndex(owner);
      index.folders.forEach(folder=>{folder.itemIds=folder.itemIds.filter(id=>id!==item.id);});
      delete index.itemTags[item.id];
    }
  },item.noteId??ownerId);
}

export function removeCollectionFolder(project:Snapshot['project'],folderId:string) {
  return changeCollection(project,note=>{
    const index=editableIndex(note);
    index.folders=index.folders.filter(folder=>folder.id!==folderId);
  });
}
