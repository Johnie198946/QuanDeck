import {readWorkDocument} from './workDocument';
import {currentWorkTexts} from './projections/noteWork';
import {currentTaskExecution} from './projectTaskInput';
import {buildProjectBranches} from './projections/projectBranches';
import {isDiscarded} from './taskClosure';
import {businessTasks} from './businessTasks';
import {visibleCollection} from './collectionChoices';
import {desktopHost} from '../integration/desktop';
import {readKnowledge} from './knowledgeStore';
import {type KnowledgeLibrary} from './knowledgeNotes';
import {materialNotes} from './taskExcerpts';
import {reusableOutcome} from './materialRecall';
import {hashText} from './contentHash';
import {copyNoteDispatchFiles} from './noteDispatchPictures';
import {readOutputBlob} from './outputFiles';
import {getProjectSpaceCollection,projectTripNote,projectFileItem,type ProjectCollectionItem} from './projections/projectSpaceCollection';
import type {WorkdeckDataSource} from './repository';
import {validateTaskAttachments} from './taskAttachments';
import {collectionTaskReference} from './taskBriefFields';
import type {OutputAttachment,Snapshot} from './types';

export type ProjectTaskSource=ReturnType<typeof taskMaterial>;

/** Pin the selected revision. A duplicate filename in another folder or a new
 * revision in the same folder must not silently replace the chosen bytes. */
export function taskMaterial(projectId:string,item:ProjectCollectionItem){
  const {background,fingerprint}=collectionTaskReference(projectId,item);
  return {projectId,id:item.id,title:item.title,background,fingerprint,files:item.files??[]};
}

export {projectFileItem};

export function projectMaterialChoices(snapshot:Snapshot,library:KnowledgeLibrary){
  const id=snapshot.project.id;
  const collection=visibleCollection(getProjectSpaceCollection(library,id,snapshot),projectTripNote(library,id));
  // Offer only results explicitly filed into this project. Never select a
  // result for the user, or pull in the surrounding note or its other files.
  const receipts=materialNotes(library,id).flatMap(note=>(note.todos??[]).flatMap((todo):ProjectCollectionItem[]=>{
    if(todo.outcome?.projectId!==id)return [];
    const result=reusableOutcome(todo);
    if(!result)return [];
    const sourceId=hashText(JSON.stringify([note.id,todo.id,result.at]));
    return [{id:'agenda-result:'+sourceId,sourceId,source:'note',noteId:note.id,title:todo.text,
      text:[result.text,result.url].filter(Boolean).join('\n'),files:result.files,at:result.at}];
  }));
  return [...collection,...receipts.sort((a,b)=>b.at.localeCompare(a.at))];
}

function currentMaterials(snapshot:Snapshot,library:KnowledgeLibrary) {
  const items=projectMaterialChoices(snapshot,library);
  const files=[...snapshot.project.attachments??[],...businessTasks(snapshot)
    .filter(t=>!isDiscarded(t.manualClosure)&&!snapshot.collaboration?.tasks[t.id]?.archived)
    .flatMap(task=>[...task.attachments??[],...(task.inputs??[]).flatMap(row=>row.attachments??[])])];
  return new Map([...items,...files.map(file=>projectFileItem(file))].map(item=>[item.id,item]));
}

async function verifyProjectFile(projectId:string,file:OutputAttachment){
  const host=desktopHost();
  if(host){
    if(!host.verifyProjectAttachment)throw Error('请更新客户端后再核对原件。');
    const verified=await host.verifyProjectAttachment(projectId,file.id);
    if(file.sha256&&verified.sha256!==file.sha256)throw Error('原件有变化，请重新选择。');
    return;
  }
  const blob=await readOutputBlob(projectId,file.id);
  if(blob.size!==file.size)throw Error('原件大小已变化，请重新选择。');
  if(file.sha256){
    const digest=await crypto.subtle.digest('SHA-256',await blob.arrayBuffer());
    if(Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('')!==file.sha256)
      throw Error('原件内容已变化，请重新选择。');
  }
}

export async function resolveTaskMaterials(api:Pick<WorkdeckDataSource,'listProjects'>,projectId:string,sources:ProjectTaskSource[],includeFiles=true){
  const [projects,library]=await Promise.all([api.listProjects(),readKnowledge()]);
  const snapshot=projects.find(s=>s.project.id===projectId&&!s.project.deletedAt);
  if(!snapshot)throw Error('项目已移除，请重新打开。');
  const items=currentMaterials(snapshot,library);
  for(const item of currentWorkTexts(snapshot,library.notes,sources.map(source=>source.id))){
    items.set(item.id,item.document?{...item,text:await readWorkDocument(item.document)}:item);
  }
  const selected=sources.map(source=>{
    const item=items.get(source.id);
    if(!item||source.projectId!==projectId||taskMaterial(projectId,item).fingerprint!==source.fingerprint)
      throw Error('所选资料已变化或移除，请返回重新选择。');
    return item;
  });
  const originalsBySource=new Map<string,string[]>();
  if(!includeFiles)return {attachments:[],originalsBySource};
  const files=new Map<string,OutputAttachment>();
  for(const [index,item] of selected.entries()){
    const originals=item.files??[];
    if(!originals.length)continue;
    const ids:string[]=[];
    originalsBySource.set(sources[index].fingerprint,ids);
    for(const file of originals){
      if(!item.noteId)await verifyProjectFile(projectId,file);
      // Old imports can lack a digest. Bind the returned handle to this exact
      // source id even when two files have identical names and byte lengths.
      const [target]=item.noteId?await copyNoteDispatchFiles(projectId,item.noteId,[file],undefined,undefined,true):[file];
      if(!target||target.name!==file.name||target.size!==file.size||file.sha256&&file.sha256!==target.sha256)
        throw Error('没有读到所选原件，请重新选择。');
      files.set(target.id,target);
      if(!ids.includes(target.id))ids.push(target.id);
    }
  }
  return {attachments:validateTaskAttachments([...files.values()]),originalsBySource};
}

export async function prepareTaskMaterials(...args:Parameters<typeof resolveTaskMaterials>){
  return (await resolveTaskMaterials(...args)).attachments;
}

/** Only a current execution can offer "continue with Agent". New, personal and
 * unassigned work stays available for explicit attachment without dispatch. */
export function materialTargets(snapshot:Snapshot){
  const keys=new Set(businessTasks(snapshot).map(task=>task.id));
  return buildProjectBranches(snapshot).flatMap(branch=>{
    const {taskId:id,task,itemId}=branch;
    const unit=snapshot.collaboration?.tasks[id];
    if(itemId||!keys.has(id)||task.manualClosure||unit?.archived||unit?.status==='done'||
      unit?.status==='cancelled'||branch.tone==='done')return [];
    const {session,identity}=currentTaskExecution(snapshot,id);
    const agent=session&&!task.personalChecklist&&snapshot.agents.find(item=>item.id===session.agentId);
    return [{id,title:branch.title,version:unit?.version,status:branch.status,
      group:snapshot.projectPlanning?.subprojects?.find(item=>item.id===task.subprojectId)?.name,
      session:identity,
      agent:agent?agent.name:undefined}];
  });
}
