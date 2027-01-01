import { readProjectById } from './projectUpdates';
import {mutateKnowledge,readKnowledge} from './knowledgeStore';
import {linkedTripNote} from './projections/projectSpaceCollection';
import type {WorkdeckDataSource} from './repository';
import {alreadyCollected,refKey,resolveTripMaterial,tripProjectMaterials,unavailableMaterial} from './projections/tripProjectMaterials';
import type {TripOriginal,TripProjectRef} from './tripMaterials';

type ProjectReader=Pick<WorkdeckDataSource,'listProjects'>;
async function project(api:ProjectReader,id:string){
  const snapshot=await readProjectById(api, id);
  if(!snapshot)throw Error(unavailableMaterial);
  return snapshot;
}

export async function currentTripMaterial(api:ProjectReader,id:string,source:TripOriginal){
  const ref=source.projectRef;
  if(!ref)throw Error(unavailableMaterial);
  const [snapshot,library]=await Promise.all([project(api,ref.projectId),readKnowledge()]);
  const note=library.notes.find(n=>n.id===id);
  const active=note?.studio?.collected?.find(c=>c.id===source.id&&!c.archived);
  if(!note||!active?.projectRef||refKey(active.projectRef)!==refKey(ref))throw Error(unavailableMaterial);
  return {snapshot,row:resolveTripMaterial(library,note,snapshot,ref)};
}

// Store only references. A CAS retry must re-check the project membership,
// all revisions and existing pins before committing any of a batch.
export async function referenceTripMaterials(api:ProjectReader,id:string,selected:TripProjectRef[],fromProject=false){
  if(!selected.length)throw Error('请选择要引用的资料。');
  const snapshot=await project(api,selected[0].projectId);
  const keys=new Set(selected.map(refKey)),items=new Set(selected.map(ref=>ref.itemId));
  const at=new Date().toISOString();
  let added=0;
  await mutateKnowledge(library=>{
    const note=library.notes.find(n=>n.id===id&&!n.archivedAt);
    if(note?.studio?.kind!=='travel')throw Error(unavailableMaterial);
    if(fromProject&&linkedTripNote(library,snapshot.project.id)?.id!==id)throw Error('关联的旅行笔记已变化，请从目标笔记中引用。');
    const rows=tripProjectMaterials(library,note,snapshot,items);
    const originals=note.studio.collected??=[];
    const newRows:TripOriginal[]=[];
    for(const key of keys){
      const row=rows.get(key);
      if(!row)throw Error(unavailableMaterial);
      const existing=alreadyCollected(note,row);
      if(existing?.archived)throw Error('这份原件已收起，可在素材页恢复。');
      if(!existing)newRows.push({id:crypto.randomUUID(),at,kind:row.kind,title:'项目资料',body:'',projectRef:row.ref});
    }
    added=newRows.length;
    if(added){
      originals.unshift(...newRows);
      note.deferStoryAnalysis=true;
      note.updatedAt=at;
    }
  },id);
  return added;
}

export function unlinkTripMaterial(id:string,original:TripOriginal){
  return mutateKnowledge(library=>{
    const note=library.notes.find(n=>n.id===id&&!n.archivedAt);
    const originals=note?.studio?.collected;
    const entry=originals?.find(c=>c.id===original.id);
    if(!note||note.studio?.kind!=='travel'||!originals||!entry?.projectRef||!original.projectRef||
      refKey(entry.projectRef)!==refKey(original.projectRef))throw Error(unavailableMaterial);
    originals.splice(originals.indexOf(entry),1);
    note.updatedAt=new Date().toISOString();
  },id);
}
