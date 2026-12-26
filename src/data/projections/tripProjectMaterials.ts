import {visibleCollection} from '../collectionChoices';
import type {KnowledgeLibrary,KnowledgeNote} from '../knowledgeNotes';
import {publicImageLink} from '../publicImageLink';
import {collectionTaskReference} from '../taskBriefFields';
import type {TripOriginal,TripProjectRef} from '../tripMaterials';
import type {OutputAttachment,Snapshot} from '../types';
import {getProjectSpaceCollection,projectTripNote,type ProjectCollectionItem} from './projectSpaceCollection';

export type TripProjectMaterial={
  ref:TripProjectRef; item:ProjectCollectionItem; file?:OutputAttachment;
  title:string; body:string; url?:string; kind:TripOriginal['kind'];
};

export const refKey=(ref:TripProjectRef)=>JSON.stringify([ref.projectId,ref.itemId,ref.fileId,ref.fingerprint]);
export const unavailableMaterial='项目资料已移除、更新或不属于当前项目，请重新选择。';

function fileKind(file:OutputAttachment):TripOriginal['kind']|undefined{
  if(!file.size||file.size>25*1024*1024)return;
  if(/\.pdf$/i.test(file.name))return 'pdf';
  if(/\.(png|jpe?g|webp)$/i.test(file.name))return 'image';
  if(/\.(txt|md|csv)$/i.test(file.name))return 'text';
}

// Never resolve by title, folder or a fallback project. A saved task, message
// and note may have different file owners even when their filenames match.
export function tripProjectMaterials(library:KnowledgeLibrary,note:KnowledgeNote,snapshot?:Snapshot,only?:ReadonlySet<string>){
  const projectId=note.studio?.work?.owner?.project;
  const rows=new Map<string,TripProjectMaterial>();
  if(!projectId||note.archivedAt||note.studio?.kind!=='travel'||!snapshot||
    snapshot.project.id!==projectId||snapshot.project.deletedAt||library.deletedNoteIds?.includes(note.id))return rows;
  const items=visibleCollection(getProjectSpaceCollection(library,projectId,snapshot),projectTripNote(library,projectId));
  for(const item of items){
    if(item.flight||only&&!only.has(item.id)||item.noteId&&library.deletedNoteIds?.includes(item.noteId))continue;
    const {fingerprint}=collectionTaskReference(projectId,item);
    const ref={projectId,itemId:item.id,fingerprint};
    if(item.text.trim()){
      const url=publicImageLink(item.text.split('\n',1)[0].trim());
      rows.set(refKey(ref),{ref,item,title:item.title,body:item.text,kind:url?'link':'text',url});
    }
    for(const file of item.files??[]){
      const kind=fileKind(file);
      if(!kind)continue;
      const pin={...ref,fileId:file.id};
      rows.set(refKey(pin),{ref:pin,item,file,title:file.name,kind,body:''});
    }
  }
  return rows;
}

export function resolveTripMaterial(library:KnowledgeLibrary,note:KnowledgeNote,snapshot:Snapshot|undefined,ref:TripProjectRef){
  const row=tripProjectMaterials(library,note,snapshot,new Set([ref.itemId])).get(refKey(ref));
  if(!row)throw Error(unavailableMaterial);
  return row;
}

export function alreadyCollected(note:KnowledgeNote,row:TripProjectMaterial){
  return note.studio?.collected?.find(source=>{
    if(source.projectRef)return refKey(source.projectRef)===refKey(row.ref);
    if(row.file)return !!row.file.sha256&&note.attachments.some(f=>f.id===source.fileId&&f.sha256===row.file!.sha256);
    return !source.fileId&&source.body===row.body&&source.url===row.url;
  });
}
