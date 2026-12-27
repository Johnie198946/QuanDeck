import {readKnowledge} from './knowledgeStore';
import {copyNoteDispatchFiles} from './noteDispatchPictures';
import {verifiedNoteFiles,type TaskNoteFile,verifyMaterialNotes} from './taskExcerpts';
import {canPrepareMaterials,hasTaskSources,materialQuestion,hasReference,emptyMaterials,hasMaterials,readPreparedMaterials,type MaterialKind,type PreparedMaterials} from './taskPreparation';
import {resolveTaskMaterials,taskMaterial,type ProjectTaskSource} from './projectTaskMaterials';
import {saveOutputFile} from './outputFiles';
import {checkPendingFiles,validateTaskAttachments} from './taskAttachments';
import type {ProjectCollectionItem} from './projections/projectSpaceCollection';
import type {WorkdeckDataSource} from './repository';
import type {Snapshot,OutputAttachment,Task} from './types';
import {parallelScope} from './parallelTask';
import {taskObjective} from './taskRouting';
import {taskCard} from './projections/taskBriefData';

// File handles exist only in the picker and the local draft. Resolve them
// against the owning project on save, not when browsing or cancelling.
export type TaskMaterialDraft={
  content:PreparedMaterials;noteFiles:TaskNoteFile[];files:OutputAttachment[];uploads:File[];sources:ProjectTaskSource[];
};
export function taskMaterialDraft(task?:Task):TaskMaterialDraft{
  return {content:task?.brief?.preparation??emptyMaterials(),files:task?.attachments??[],uploads:[],sources:[],noteFiles:[]};
}
export const draftFiles=(d:TaskMaterialDraft)=>[...d.files,...d.uploads,...d.noteFiles.map(row=>row.file),...d.sources.flatMap(row=>row.files)];
export const hasSelection=(d:TaskMaterialDraft)=>hasMaterials(d.content)||draftFiles(d).length>0;

export const hasDraftSource=(d:TaskMaterialDraft)=>hasReference(d.content)||draftFiles(d).length>0;

export function linkedOriginals(content:PreparedMaterials){
  return new Set(content.excerpts.flatMap(row=>row.projectFiles??[]));
}

export function editMaterialDraft(draft:TaskMaterialDraft,patch:Partial<PreparedMaterials>){
  const content={...draft.content,...patch};
  if(!patch.excerpts)return {...draft,content};
  const refs=new Set(content.excerpts.filter(row=>row.project).map(row=>row.key));
  // Removing a project quote removes its original even after reopening.
  // Independent files and originals shared by another quote must survive.
  const before=linkedOriginals(draft.content),after=linkedOriginals(content);
  const files=draft.files.filter(file=>!before.has(file.id)||after.has(file.id));
  return {...draft,content,files,sources:draft.sources.filter(item=>refs.has(item.fingerprint))};
}

export function toggleProjectSource(draft:TaskMaterialDraft,id:string,item:ProjectCollectionItem,kind:MaterialKind){
  const source=taskMaterial(id,item);
  const key=source.fingerprint;
  const {excerpts}=draft.content;
  if(excerpts.some(row=>row.key===key))return editMaterialDraft(draft,{excerpts:excerpts.filter(row=>row.key!==key)});
  if(excerpts.filter(row=>row.project).length>=20)throw Error('一次最多选择 20 份项目资料。');
  const next={...draft,sources:[...draft.sources,source],content:{...draft.content,
    excerpts:[...excerpts,{key,kind,source:'项目资料',text:source.background,project:id}]}};
  checkPendingFiles([],draftFiles(next).length);
  return next;
}

export async function checkedDraft(draft:TaskMaterialDraft,projectId?:string){
  checkPendingFiles(draft.uploads,draftFiles(draft).length-draft.uploads.length);
  const content=readPreparedMaterials(draft.content,projectId);
  if(content?.excerpts.some(row=>row.note)||draft.noteFiles.length){
    const library=await readKnowledge();
    if(content)verifyMaterialNotes(content,library);
    if(draft.noteFiles.length)verifiedNoteFiles(library,draft.noteFiles);
  }
  return content;
}

export async function bindTaskMaterials(api:Pick<WorkdeckDataSource,'listProjects'>,id:string,draft:TaskMaterialDraft,extra:OutputAttachment[]=[]){
  const files=[...extra,...draft.files];
  const prepared=draft.sources.length?await resolveTaskMaterials(api,id,draft.sources):undefined;
  const linked=linkedOriginals(draft.content);
  const independent=new Set(files.filter(f=>!linked.has(f.id)).map(f=>f.id));
  if(prepared)files.push(...prepared.attachments);
  if(draft.noteFiles.length){
    const selected=verifiedNoteFiles(await readKnowledge(),draft.noteFiles);
    for(const {noteId,file} of selected){
      const [copy]=await copyNoteDispatchFiles(id,noteId,[file],undefined,undefined,true);
      if(!copy||copy.name!==file.name||copy.size!==file.size||file.sha256&&copy.sha256!==file.sha256)
        throw Error('笔记附件已变化，请重新选择。');
      files.push(copy);
    }
  }
  for(const file of draft.uploads)files.push(await saveOutputFile(id,file,true));
  const attachments=validateTaskAttachments([...new Map(files.map(file=>[file.id,file])).values()]);
  const preparation=await checkedDraft(draft,id);
  if(prepared&&preparation)for(const row of preparation.excerpts){
    const refs=prepared.originalsBySource.get(row.key)?.filter(id=>!independent.has(id));
    if(row.project&&refs?.length)row.projectFiles=refs;
  }
  return {attachments,preparation};
}

export async function saveTaskMaterials(api:WorkdeckDataSource,snapshot:Snapshot,task:Task,draft:TaskMaterialDraft){
  const id=snapshot.project.id;
  const {attachments,preparation}=await bindTaskMaterials(api,id,draft);
  const edit={expectedScope:parallelScope(snapshot,task),preparation};
  const result=await api.setTaskAttachments(id,task.id,attachments,undefined,(task.attachments??[]).map(f=>f.id),edit);
  if(!result.ok)throw Error(result.message||'素材未保存，请重试。');
  const bound={...task,attachments};
  if(preparation)bound.brief={...(task.brief??{background:'',plan:'',deliverable:'',criteria:[]}),preparation};
  else if(task.brief){bound.brief={...task.brief};delete bound.brief.preparation}
  return parallelScope(snapshot,bound);
}

export async function needsMaterialReview(snapshot:Snapshot,task:Task){
  if(!canPrepareMaterials(snapshot,task))return false;
  const content=task.brief?.preparation;
  if(!hasTaskSources(task)){
    const {fields,files}=taskCard(snapshot,await readKnowledge(),task);
    return !files.length && !!materialQuestion(taskObjective(task,fields),fields,content);
  }
  if(content?.excerpts.some(row=>row.note)){
    try{verifyMaterialNotes(content,await readKnowledge())}catch{return true}
  }
  return false;
}
