import {appliedChoices,collectionReview,materialBasis,oppositeStay,optionId,unresolved,type ReviewItem} from './collectionChoices';
import {linkedTripNote} from './projections/projectSpaceCollection';
import {projectSources} from './projections/projectPlanContext';
import {guideChapterKey,guideSourceHash,itineraryChapter} from './guideChapter';
import type {KnowledgeLibrary} from './knowledgeNotes';
import type {ChatNote} from './projectChatRecords';
import {analysisNoteId} from './projectAnalysisIdentity';
import {outcomeGuideSources, type OutcomeGuide} from './outcomeGuide';
import {bindOutcomeDays, travelContext} from './travelOutcome';
import type {Snapshot,OutputAttachment} from './types';
import {routeStops,type GoogleNotePoint,type GoogleNoteRoute} from './noteMap';
import type {TripItem} from './tripPlan';

export {guideChapterKey,guideSourceHash};
const organizedChapter=guideChapterKey(undefined,'organized-outcome');
export function sourceEdition({id,at,sources,materialBasis,manual}:OutcomeGuide){
  return {id,at,materialBasis,manual,sources:sources.map(({id,title,status,at,materialId,taskId,itemId,logId})=>
    ({id,title,status,at,materialId,taskId,itemId,logId}))};
}
export const outcomeSourceHash=(guide:OutcomeGuide)=>guideSourceHash({title:guide.title,text:guide.body});

export function guideOwner(library:KnowledgeLibrary, project:Pick<Snapshot['project'],'id'|'name'>):ChatNote {
  const id=analysisNoteId(project.id);
  let note=library.notes.find(row=>row.id===id);
  if (note?.archivedAt || library.deletedNoteIds?.includes(id)) throw Error('项目笔记已移除。');
  if (!note) {
    const at=new Date().toISOString();
    note={id,title:project.name+' · 项目分析',body:'',createdAt:at,updatedAt:at,revision:1,attachments:[],expansions:[],history:[]};
    library.notes.push(note);
  }
  return note;
}

// Checked again on every compare-and-swap retry. No global adoption or mutation
// of the source material, manual itinerary, flight, or a published edition.
export function applyCollectionChoice(library:KnowledgeLibrary,snapshot:Snapshot,expected:Pick<ReviewItem,'key'|'fingerprint'>,
  choice:string|'parallel'|'reopen') {
  if(snapshot.project.deletedAt)throw Error('项目已移除。');
  const {issues}=projectSources(library,snapshot);
  const row=issues.find(r=>r.key===expected.key);
  if(!row||row.fingerprint!==expected.fingerprint)throw Error('方案已更新，请按最新资料重新核对。');
  const compared=row.options.map(optionId).sort();
  if(choice!=='parallel' && choice!=='reopen' && !compared.includes(choice))throw Error('请从当前方案中选择。');
  const note=guideOwner(library,snapshot.project);
  (note.collectionChoices??={})[row.key]={at:new Date().toISOString(),revision:crypto.randomUUID(),compared,
    ...(choice==='parallel'?{parallel:true}:choice==='reopen'?{}:{selected:choice})};
}

/** Both paths commit against the latest library in one transaction. */
export function applyProjectOutcome(library:KnowledgeLibrary,snapshot:Snapshot,previous:string|undefined,guide:OutcomeGuide) {
  const note=guideOwner(library,snapshot.project);
  const current=note.projectOutcome ?? note.projectOutcomeDraft;
  if(note.projectOutcome?.id===guide.id && note.projectOutcome.sourceKey===guide.sourceKey)return note.projectOutcome;
  if(current?.id!==previous)throw Error('成果笔记已在另一窗口更新，请重新打开。');
  if((guide.sourceKey || guide.travel) && guide.sourceKey!==outcomeGuideSources(snapshot,library).sourceKey)
    throw Error('行程或资料已更新，请重新整理。');
  const {items,stamps,basis,issues,dates}=projectSources(library,snapshot);
  const mismatch=oppositeStay(issues,dates,guide.travel);
  if(mismatch)throw Error(mismatch.topic+'与已选的'+mismatch.selected!.value+'不符。原报告已保留，请重新整理。');
  // New AI wording can refine the advice, never revoke a decision or reassign a citation.
  const previousPairs=note.collectionReview?.comparisons.filter(row=>row.options.every(o=>stamps.get(o.id)===o.stamp))??[];
  const comparisons=previousPairs.map(row=>({...row,
    advice:note.collectionReview?.basis && basis!==note.collectionReview.basis?
      '请按两份收藏的适用范围和生效日期核对。':row.advice}));
  for(const row of guide.comparisons??[]){
    const prior=comparisons.find(other=>other.night===row.night && other.options.length===row.options.length &&
      other.options.every(o=>row.options.some(newer=>newer.id===o.id && (row.night||o.value===newer.value))));
    if(prior)prior.advice=row.advice;
    else if(comparisons.length<32)comparisons.push(row);
  }
  const review={sourceKey:guide.sourceKey??'',comparisons,basis};
  const pending=collectionReview(items,{...note,collectionReview:review}).issues.some(unresolved);
  if(guide.comparisons || comparisons.length || pending)note.collectionReview={...review,held:!!(pending&&current)};
  else delete note.collectionReview;
  // Keep the visible edition (including user edits) while the choice is open.
  if(pending && current)return {...current,reviewPending:true};
  guide={...guide};
  delete guide.comparisons;
  delete guide.reviewPending;
  const planOwner=linkedTripNote(library,snapshot.project.id)??note;
  const previousPlan=planOwner.projectTripPlan;
  if(guide.travel){
    const travel=bindOutcomeDays(planOwner,snapshot.project.name,guide.travel);
    guide={...guide,travel};
  }
  // Only rebase a live edit. Never assign edits from a removed day to another day.
  function retainEdit(key:string,from:{title:string;text:string},to:{title:string;text:string}){
    const edit=note.projectGuideEdits?.[key];
    if(!edit||edit.sourceHash!==guideSourceHash(from))return;
    if(edit.title===from.title&&!edit.sourceEdition?.manual)edit.title=to.title;
    if(edit.text===from.text&&!edit.sourceEdition)edit.text=to.text;
    else if(current&&key===organizedChapter)edit.sourceEdition??=sourceEdition(current);
    edit.sourceHash=guideSourceHash(to);
  }
  if(current?.manual){
    const edits=note.projectGuideEdits??={};
    const existing=edits[organizedChapter];
    const manual=existing?.sourceHash===outcomeSourceHash(current)?existing:undefined;
    edits[organizedChapter]={title:manual?.title??current.title,text:manual?.text??current.body,
      figure:manual?.figure,revision:crypto.randomUUID(),sourceHash:outcomeSourceHash(guide),sourceEdition:sourceEdition(current)};
  }else if(current)retainEdit(organizedChapter,{title:current.title,text:current.body},{title:guide.title,text:guide.body});
  const plan=planOwner.projectTripPlan;
  if(plan && previousPlan && note.projectGuideEdits && guide.travel){
    previousPlan.days.forEach((day,index)=>{
      const next=plan.days.findIndex(item=>item.id===day.id);
      if(next<0)return;
      const old=itineraryChapter(previousPlan,index,current?.travel);
      retainEdit(guideChapterKey(undefined,old.id),old,itineraryChapter(plan,next,guide.travel));
    });
  }
  const applied=appliedChoices(issues);
  note.projectOutcome={...guide,...(items.length&&{materialBasis:materialBasis(items,note)}),...(applied&&{appliedChoices:applied})};
  delete note.projectOutcomeDraft;
  // A new citation set or added day slots can change the available inputs.
  note.projectOutcome.sourceKey=outcomeGuideSources(snapshot,library).sourceKey;
  if(note.collectionReview)note.collectionReview={...note.collectionReview,
    sourceKey:note.projectOutcome.sourceKey,basis:collectionReview(items,note).basis};
  return note.projectOutcome;
}

function photos(point?:GoogleNotePoint) {
  if(point)return [point.photoUrl,point.photo?.url,point.receiptPhotos];
}
const routePhotos=(map?:GoogleNoteRoute)=>map && routeStops(map).map(photos);
const fileKey=(file:OutputAttachment)=>[file.id,file.name,file.sha256];
const visitPictures=(item:TripItem)=>[item.id,item.sourceId,item.images.map(image=>[image.name,image.url,
  image.file && fileKey(image.file)]),photos(item.place),routePhotos(item.map)];

/** Cheap prefilter for knowledge writes. Only the full source key authorizes a generation. */
function inputRows(library:KnowledgeLibrary,owners:ReadonlyMap<string,string>) {
  const rows=new Map<string,unknown[]>();
  function add(id:string,value:unknown) {
    const values=rows.get(id);
    if(values)values.push(value);
    else rows.set(id,[value]);
  }
  for(const note of library.notes as ChatNote[]){
    if(note.archivedAt)continue;
    const projectId=owners.get(note.id);
    if(projectId && note.collectionEdits)add(projectId,note.collectionEdits);
    if(projectId && note.collectionChoices)add(projectId,note.collectionChoices);
    const images=(files:OutputAttachment[]=[])=>files.filter(file=>file.type.startsWith('image/')).map(file=>
      [fileKey(file),note.pictureGallery?.pictures[file.id]?.title]);
    for(const record of note.records??[])if(record.project?.id)
      add(record.project.id,[note.id,record.id,record.title,record.body,record.answerSnapshot,record.createdAt,record.attachments?.map(fileKey),images(record.attachments),routePhotos(record.tripMap)]);
    const attachments=note.projectQuotes?.length ? images(note.attachments) : undefined;
    for(const quote of note.projectQuotes??[])
      add(quote.projectId,[note.id,note.title,quote.id,quote.markdown||quote.text,quote.at,attachments]);
    const trip=note.studio?.kind==='travel'&&note.studio.work?.owner?.project;
    if(trip&&linkedTripNote(library,trip)?.id===note.id){
      const plan=note.projectTripPlan;
      add(trip,[note.id,plan?.revision,plan?.schedule,plan?.days.map(d=>d.id),note.studio?.favorites]);
    }
    if(!projectId)continue;
    const ids=new Set(note.projectCollectedReplies);
    if(ids.size){
      add(projectId,[...ids].map(id=>[id,note.projectCollectionNames?.[id]]));
      for(const turn of note.projectAnalysisChat??[])if(ids.has(turn.id))
        add(projectId,[turn.id,turn.at,turn.question,turn.reply?.revision?.markdown??turn.reply?.text,
          turn.materials?.flatMap(item=>item.kind==='link'?[]:[fileKey(item.file)])]);
    }
    const plan=note.projectTripPlan;
    if(plan || note.projectFlights?.length)
      add(projectId,[!!plan,plan?.hiddenSourceIds,travelContext(note),plan?.ideas.map(visitPictures),
        plan?.days.map(day=>[day.id,day.items.map(visitPictures)])]);
  }
  return rows;
}

export function changedOutcomeProjects(previous:KnowledgeLibrary,latest:KnowledgeLibrary,owners:ReadonlyMap<string,string>,projects?:ReadonlyMap<string,Snapshot>){
  const before=inputRows(previous,owners),after=inputRows(latest,owners);
  // A linked todo can receive a progress entry without a project-store write.
  // Compare its own fields only, never the surrounding personal notebook.
  if(projects){
    const collect=(library:KnowledgeLibrary)=>{
      const todos=new Map<string,unknown>();
      for(const note of library.notes)if(!note.archivedAt)for(const todo of note.todos??[])
        todos.set(JSON.stringify([note.id,todo.id]),[todo.dueAt,todo.scheduleTitle,todo.progress,todo.completedAt]);
      return todos;
    };
    const prior=collect(previous),current=collect(latest);
    for(const [id,snapshot] of projects){
      if(snapshot.project.outcomeNoteTemplate!=='management')continue;
      for(const task of Object.values(snapshot.tasks))for(const input of task.inputs??[]){
        const ref=input.noteSource;
        if(!ref?.todoId)continue;
        const key=JSON.stringify([ref.noteId,ref.todoId]);
        if(prior.has(key))before.set(id,[...(before.get(id)??[]),prior.get(key)]);
        if(current.has(key))after.set(id,[...(after.get(id)??[]),current.get(key)]);
      }
    }
  }
  return [...new Set([...before.keys(),...after.keys()])].filter(id=>JSON.stringify(before.get(id))!==JSON.stringify(after.get(id)));
}
