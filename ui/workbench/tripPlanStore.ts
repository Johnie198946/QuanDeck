import {queueUnownedNoteFiles} from '../../src/data/noteArtworkFiles';
import { blankNote } from '../../src/components/knowledge/noteDraft';
import type { KnowledgeLibrary } from '../../src/data/knowledgeNotes';
import { copyNoteDispatchFiles } from '../../src/data/noteDispatchPictures';
import { mutateKnowledge, readKnowledge } from '../../src/data/knowledgeStore';
import type { ChatNote } from '../../src/data/projectChatRecords';
import type { OutputAttachment } from '../../src/data/types';
import { applyTripSource, emptyTripPlan, referencedImageIds, type TripImage, type TripItem, type TripPlan, type TripSource, type TripTarget } from '../../src/data/tripPlan';
import { analysisNoteId } from '../../src/data/projectAnalysisIdentity';
import { linkedTripNote,projectTripNote } from '../../src/data/projections/projectSpaceCollection';
import {inferAtlasRoute,validateAtlasRoute} from '../../src/data/maps/confirmedRoute';
import {atlasFileIds} from '../../src/data/maps/routeAtlasTypes';
import {ensureRouteAtlas} from '../../src/data/maps/routeAtlasArtwork';
import {tripItemMap} from '../../src/data/maps/tripMapData';
import {reconcileDayRoutes} from '../../src/data/maps/dayRoute';
import {resolveGoogleAtlasRoute} from '../../src/data/maps/googleAtlasRoute';
import {resumeDayRoutes} from './tripDayRoutes';
export { collectTripSources, type CollectedProjectSource } from '../../src/data/projections/projectSpaceCollection';

export function readTripPlan(library:KnowledgeLibrary,projectId:string,projectName:string):TripPlan {
  return projectTripNote(library,projectId)?.projectTripPlan ?? emptyTripPlan(projectName);
}

async function changePlan(projectId:string,projectName:string,change:(current:TripPlan)=>TripPlan) {
  const library=await mutateKnowledge(library=>{
    const id=analysisNoteId(projectId);
    let note=linkedTripNote(library,projectId)??library.notes.find(note=>note.id===id) as ChatNote | undefined;
    if (library.deletedNoteIds?.includes(id) || note?.archivedAt) throw Error('项目笔记已移除，请重新打开项目。');
    const current=note?.projectTripPlan ?? emptyTripPlan(projectName);
    const next=change(current);
    if (next===current) return;
    if (!note) {
      note={...blankNote(id),title:projectName+' · 项目分析'};
      library.notes.push(note);
    }
    // mutateKnowledge re-reads and reapplies the operation on each CAS retry.
    note.projectTripPlan={...next,days:reconcileDayRoutes(next.days,current.days),revision:current.revision+1};
  });
  const plan=readTripPlan(library,projectId,projectName);
  void resumeDayRoutes(projectId,plan.days).catch(error=>console.error('保存行程路线失败',error));
  return plan;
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
    const recordFile=note?.records?.filter(record=>record.project?.id===project)
      .flatMap(record=>record.attachments??[]).find(file=>file.id===image.file!.id);
    const shared=note?.projectQuotes?.some(quote=>quote.projectId===project && referencedImageIds(quote.markdown || quote.text).has(image.file!.id));
    const file=recordFile || (shared ? note?.attachments.find(file=>file.id===image.file!.id) : undefined);
    if (!note || !file?.type.startsWith('image/')) throw Error('原笔记中的图片已移除或已取消归档，请重新选择素材。');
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

const routeSourceKey=(item:TripItem)=>JSON.stringify([item.title,item.body,item.map,item.place]);
/** Prepare immutable artwork before the CAS write. A failed render leaves the old note and editor intact. */
async function prepareRouteItems(project:string,previous:TripPlan,next:TripPlan,files:string[]) {
  const saved=new Map([...previous.ideas,...previous.days.flatMap(day=>day.items)].map(item=>[item.id,item]));
  const prepared=new Map<string,{source:string;item:TripItem}>();
  for(const item of [...next.days.flatMap(day=>day.items),...next.ideas.filter(item=>item.routeDraft)]) {
    const old=saved.get(item.id),source=routeSourceKey(item);
    if(!item.routeDraft && old && source===routeSourceKey(old))continue;
    const {routeDraft,routeAtlas,...plain}=item;
    const requested=routeDraft??inferAtlasRoute(plain.title,plain.body,tripItemMap(plain));
    if(!requested) {
      if(routeAtlas)prepared.set(item.id,{source,item:plain});
      continue;
    }
    validateAtlasRoute(requested);
    const route=await resolveGoogleAtlasRoute(requested);
    const artwork=await ensureRouteAtlas(analysisNoteId(project),route,old?.routeAtlas?.artwork??routeAtlas?.artwork);
    files.push(...atlasFileIds(artwork));
    prepared.set(item.id,{source,item:{...plain,routeAtlas:{route,artwork}}});
  }
  // Reapply just the decoration to the latest item, retaining simultaneous scheduling changes.
  return (item:TripItem):TripItem=>{
    const match=prepared.get(item.id);
    if(!match||match.source!==routeSourceKey(item))return item;
    const {routeDraft,routeAtlas,...plain}=item;
    return {...plain,...(match.item.routeAtlas&&{routeAtlas:match.item.routeAtlas})};
  };
}
function decoratePlan(plan:TripPlan,decorate:(item:TripItem)=>TripItem):TripPlan {
  return {...plan,ideas:plan.ideas.map(decorate),days:plan.days.map(day=>({...day,items:day.items.map(decorate)}))};
}

async function withPreparedRoutes(project:string,before:TripPlan,next:TripPlan,
  save:(decorate:(item:TripItem)=>TripItem)=>Promise<TripPlan>):Promise<TripPlan> {
  const files:string[]=[];
  try { return await save(await prepareRouteItems(project,before,next,files)); }
  finally { await queueUnownedNoteFiles(files); }
}

export async function saveTripPlan(projectId:string,projectName:string,draft:TripPlan):Promise<TripPlan> {
  const items=[...draft.ideas,...draft.days.flatMap(day=>day.items)];
  const copies=await projectPictures(projectId,items.flatMap(item=>item.images));
  function owned(item:TripItem):TripItem {
    return item.images.some(image=>copies.has(pictureKey(image))) ? {...item,...ownPictures(projectId,item.body,item.images,copies)} : item;
  }
  const previous=readTripPlan(await readKnowledge(),projectId,projectName);
  if(draft.revision!==previous.revision)throw Error('行程已在其他窗口更新，你的编辑仍保留。请重新载入最新行程后再保存。');
  return withPreparedRoutes(projectId,previous,draft,decorate=>changePlan(projectId,projectName,current=>{
    if (draft.revision!==current.revision) throw Error('行程已在其他窗口更新，你的编辑仍保留。请重新载入最新行程后再保存。');
    if (!draft.title.trim()) throw Error('请填写攻略名称。');
    const latest=new Map([...current.ideas,...current.days.flatMap(d=>d.items)].map(item=>[item.id,item]));
    return decoratePlan(draft,item=>{
      const prior=latest.get(item.id),next=decorate(item);
      if(next===item && !item.routeDraft && prior?.routeAtlas && routeSourceKey(prior)===routeSourceKey(item)){
        return owned({...item,routeAtlas:prior.routeAtlas});
      }
      return owned(next);
    });
  }));
}
export async function collectTripBatch(projectId:string, projectName:string, sources:TripSource[], target:TripTarget):Promise<TripPlan> {
  const copies=await projectPictures(projectId,sources.flatMap(source=>source.images));
  const owned=sources.map(source=>{
    const {body,images}=ownPictures(projectId,source.text,source.images,copies);
    return {...source,text:body,images};
  });
  const merge=(current:TripPlan)=>owned.reduce((plan,source)=>applyTripSource(plan,source,target),current);
  const previous=readTripPlan(await readKnowledge(),projectId,projectName);
  return withPreparedRoutes(projectId,previous,merge(previous),decorate=>changePlan(projectId,projectName,current=>{
    const merged=merge(current);
    return merged===current?current:decoratePlan(merged,decorate);
  }));
}

export function collectIntoTrip(projectId:string,projectName:string,source:TripSource,target:TripTarget) {
  return collectTripBatch(projectId,projectName,[source],target);
}
