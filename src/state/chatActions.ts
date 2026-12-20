import type {KnowledgeNote} from '../data/knowledgeNotes';
import {makeSelection} from '../data/knowledgeNotes';
import {collectNoteSelection,readKnowledge,setLibraryFavorite} from '../data/knowledgeStore';
import {isAnalysisNoteId} from '../data/projectAnalysisIdentity';
import {newTripItem} from '../data/tripPlan';
import {documentAppendix} from '../data/travelStudio';
import {linkedGuide,setStudioPlan,studioJob,writeStudioAppendix,writeStudioText} from '../data/studioStore';
import {readPaper} from '../data/workPaper';
import {saveWriting} from '../data/workStore';
import type {WorkdeckDataSource} from '../data/repository';
import type {ToolCall,Target,Citation} from '../data/chat/catalog';
import {readPreferences,saveReviewedPreferences} from './preferences';
import {clean} from '../data/chat/privacy';
import {sourceLabel} from '../data/chat/responses';

export type SavedAction={label:string;target?:Target};
export async function checkedNote(id:string,expectedRevision?:number){
  const library=await readKnowledge();
  const n=library.notes.find(n=>n.id===id&&!n.archivedAt);
  if(!n||library.deletedNoteIds?.includes(id)||isAnalysisNoteId(id))throw Error('这篇笔记已不可用，请重新选择。');
  if(expectedRevision!==undefined&&n.revision!==expectedRevision)throw Error('笔记已有修改，请重新读取最新内容后再确认。');
  return n;
}
export async function saveNoteAction(api:WorkdeckDataSource,call:ToolCall,reviewed:KnowledgeNote,value:string):Promise<SavedAction>{
  const note=await checkedNote(reviewed.id,call.expectedRevision??reviewed.revision);
  const target:Target={page:'notes',id:note.id};
  const text=value.trim();
  if(call.tool==='collect'){
    const project=(await api.listProjects()).find(s=>s.project.id===call.projectId&&!s.project.deletedAt)?.project;
    if(!project)throw Error('该项目已不可用。');
    if(!note.body.trim())throw Error('这篇笔记还没有可收藏的正文。');
    await collectNoteSelection({id:project.id,name:project.name},note.id,makeSelection(note.body,0,note.body.length),note.title);
    return {label:'已收藏到「'+project.name+'」',target:{page:'tool',tool:'materials',projectId:project.id}};
  }
  if(call.tool==='star'||call.tool==='unstar'){
    const mark=call.tool==='star';
    if(!!reviewed.libraryStarred!==!!note.libraryStarred&&!!note.libraryStarred!==mark)throw Error('收藏状态已变化，请重新核对。');
    if(!!note.libraryStarred!==mark)await setLibraryFavorite(note.id,mark);
    return {label:(mark?'已收藏':'已取消收藏')+'「'+note.title+'」',target};
  }
  if(!text)throw Error('请填写要保存的内容。');
  if(studioJob(note.id))throw Error('该笔记正在处理其他请求，请完成后重试。');
  if(call.tool==='tripIdea'){
    if(note.projectTripPlan?.revision!==reviewed.projectTripPlan?.revision)throw Error('行程已有修改，请重新核对。');
    if(!note.projectTripPlan&&note.studio?.kind!=='travel')throw Error('请选择旅行笔记。');
    if(note.projectTripPlan?.ideas.some(r=>r.title===text))return {label:'「'+text+'」已在想去清单',target};
    await setStudioPlan(note,plan=>{plan.ideas.push(newTripItem(text))});
    return {label:'已把「'+text+'」加入想去清单',target};
  }
  if(call.tool!=='rename'&&call.tool!=='append')throw Error('请选择要执行的笔记操作。');
  const rename=call.tool==='rename';
  const title=rename?text:note.title;
  const body=rename?note.body:[note.body,text].filter(Boolean).join('\n\n');
  if(note.studio?.work){
    const paper=readPaper({...note,title,body});
    await saveWriting(note,paper,crypto.randomUUID());
  }else if(!rename&&linkedGuide(note)){
    await writeStudioAppendix(note,[documentAppendix(note.studio),text].filter(Boolean).join('\n\n'));
  }else await writeStudioText(note,title,body);
  return {label:rename?'已改名为「'+title+'」':'已追加到「'+title+'」',target};
}
export async function setProjectPin(api:WorkdeckDataSource,id:string,pin:boolean,before:boolean):Promise<SavedAction>{
  const snapshot=(await api.listProjects()).find(s=>s.project.id===id&&!s.project.deletedAt);
  if(!snapshot)throw Error('项目已变化。');
  const {pinnedOutcomes}=readPreferences(),current=pinnedOutcomes||[];
  if(current.includes(id)!==before)throw Error('固定状态已改变，请核对后重试。');
  if(pin!==before)await saveReviewedPreferences({pinnedOutcomes:pin?[id,...current]:current.filter(v=>v!==id)},{pinnedOutcomes});
  return {label:(pin?'已固定':'已取消固定')+'「'+snapshot.project.name+'」',target:{page:'tool',tool:'home'}};
}
export function referenceClips(refs:Citation[]){
  return refs.slice(0,6).map(r=>({id:crypto.randomUUID(),title:clean(r.title).slice(0,100),url:'',
    body:clean([sourceLabel(r),r.excerpt].join('\n')).slice(0,900),addedAt:new Date().toISOString()}));
}
