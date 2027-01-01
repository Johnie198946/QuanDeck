import {applySlideAnswer} from './slideDraft';
import {notePageContext} from "./notePages";
import {discussionStage} from './requestRouting';
import {tripInputs} from './projections/tripInputs';
import {studioMethodPlan} from './requestMethods';
import {checkPhotoSet} from './photoUpload';
import {applyConnections,type ConnectionEdit} from './projections/noteConnections';
import {draftPlace,finishCapturedPlace,keepCapturedPlace,keepPlace,noteLimit,reconcilePlaces,type PlaceDraft} from './tripEdits';
import {postPlace,type PlaceClip} from './tripPlaceCapture';
import {rememberPhotoChoice,type PostRow} from './placePhotoMatch';
import {linkDestination,refreshScheduledPlace} from './maps/tripLocationSync';
import {preparePlacePhotos,preparePostPhotos,webPictures,type PhotoEdit} from './tripPlacePhotos';
import {relatedViewpoints} from './placeContinuity';
import {bookingRow,recommendationDays,rideOptions} from './tripBookings';
import {currentVenues} from './venueUpdate';
import {tripFindings,turnFocus} from './tripRecheck';
import {cardMarkdown,sentenceBlock,type SentenceFields} from './sentenceCards';
import {hasSecret} from './chat/privacy';
import {chatFiles,checkChatImages,pastedMarkdown,pasteQuestion,questionCaption,shareSite,turnMedia,withPastedImages,type NotePaste,type TurnMedia} from './notePaste';
import {checkedPhotoCheckpoint,checkedPhotoPages,initialPhotoBody,type PhotoPurpose} from './photoBrief';
import {isLocalOnly} from './chat/commands';
import {channelEdition,channelFormat,editionChannel,mentionsLastAnswer,requestedChannel,type ChatChannel} from './chat/channels';
import {markdown,readPaper,stampPaper} from './workPaper';
import {checkResearchStep,matchesResearchDraft,outlineReview,readResearchOutline} from './researchOutline';
import {makeOffer,type WorkInput} from './workRequest';
import {verifiedPoints} from './noteReading';
import {acceptsLastDraft,afterPlanFlight,itineraryAction,sameTripOwner,sameTripRequest,tripOwner} from './tripContinuity';
import {checkReference,referenceContext,type NoteReference} from './noteDiscussion';
import {scopeKey,type WorkAction,type WorkInfo,type WorkBlock} from './workNote';
import {switchWorkBinding} from './workProduction';
import {bindConversation,conversationInputs,turnScope} from './projections/conversationMemory';
import {checkScheduleBinding,scheduleConversation,type ScheduleBinding} from './projections/scheduleNoteProjects';
import {publicImageLink} from './outcomePictures';
import {desktopHost} from '../integration/desktop';
import {watchNoteProgress} from '../integration/assistantQuestions';
import {mutateKnowledge} from './knowledgeStore';
import {mutateStudio,readDiscovery} from './discoveryStore';
import {saveOutputFile,removeOutputFile} from './outputFiles';
import {guidePicture,newOriginal,linkOriginal,matchOriginal,recognitionContext,type TripCapture} from './tripMaterials';
import {capturePlaces,captureQuery} from './tripCatalog';
import {lookupTripPlaces} from './tripAtlas';
import {attachPlacePhotos} from './tripPhotoDelivery';
import type {OutputAttachment} from './types';
import {KNOWLEDGE_FILES,updateNote,type KnowledgeLibrary,type KnowledgeNote} from './knowledgeNotes';
import {projectTripNote} from './projections/projectSpaceCollection';
import {newTripDay,type TripPlan,type TripItem} from './tripPlan';
import {checkProposal,checkedBrief,preserveStops,type TripBrief} from './tripBrief';
import {onTripCalendar,retainedDays,retainedOrigins} from './tripRevisions';
import {period,tripWindow,tripBrief} from './tripBrief';
import {journalLayout,type JournalLayout} from './travelJournal';
import {bindPlanScope,checkedDraft,itineraryBrief,itinerarySelection,resumablePlan} from './itineraryDraft';
import {adoptedPhotoPass,appendIdeaPhotos,appendPlacePhotos,canFinishInBackground,placePreview,publicCover,withOpenedAlbums} from './placePreview';
import {studioFlightInput} from './studioFlights';
import {withFlightHistory} from './studioFlightHistory';
import {decidedRoute} from './studioIntents';
import {checkNoteContinuation,failedNoteTurn} from './noteContinuation';
import {changeReceipt,currentOperation,operationContext,singleStopRequest,tripOperationContext,type TripOperation} from './tripOperations';
import {previewAlternative} from './tripAlternatives';
import {studioClock} from './studioProgress';
import {captureHeading} from './studioCapture';
import {detachedTime} from './guideRecovery';
import {initialVisitTime,suggestedStay} from './tripTiming';
import {travelDay} from './travelTime';
import {rescheduleDay,reviewDay,fixedReason,type ShiftOptions} from './dayReflow';
import {scheduleEntry,scheduleFlexibleStop,rideConflict,invalidateService,plannedVisits,routeArrival} from './studioSchedule';
import {settledPlan} from './maps/settledPlan';
import {captureVisitAdvice} from './visitAdvice';
import {checkedService} from './studioBudget';
import {newStudio,clockMinutes,manualBody,guideHeader,documentAppendix,studioContext,planFromResult,planResult,placeItem,rideItem,studioPlaces,
  publicFollowUp,type Studio,type StudioTurn,type StudioMode,type StudioProgress,type StudioResult,type StudioPlace,type TravelPhotoRef,type StudioIntent,type StudioRequest} from './travelStudio';

// The bridge receives no draft or note ID. Sending never waits on this hint.
let nextPreparation=0;
export function prepareTravelIdeas(){
  const host=desktopHost();
  if(!host?.prepareTravelIdeas||Date.now()<nextPreparation)return;
  nextPreparation=Date.now()+2000;
  void host.prepareTravelIdeas().catch(()=>{});
}

export {newStudio};
const now=()=>new Date().toISOString();
const gone='原笔记已移除，请返回笔记库。';
type Job={id:string;progress:StudioProgress;controller?:AbortController;cancelled?:boolean;background?:boolean};
// One foreground conversation per note. Once a batch's places are saved its
// sources and photos can finish independently of any newer conversation.
// Keep previews out of note storage, backups and project exports. The owner,
// turn and actual provider request must all match before a preview can open.
type SentPreview={note:string;turn:string;source:string;text:string;images:number};
const sentTexts=new Map<string,SentPreview>();
const sentKey=(note:string,turn:string,request:string)=>JSON.stringify([note,turn,request]);
export const sentStudioText=(note:string,turn:string,request:string)=>sentTexts.get(sentKey(note,turn,request));
export const sentStudioPreviews=(note:string,turn:string)=>[...sentTexts.values()].filter(item=>item.note===note&&item.turn===turn);
const running=new Map<string,readonly Job[]>();
// Session-only pointers, never a second copy of a turn. The launcher reads
// the result from the note and only a matching visit clears the pointer.
let returns:ReadonlyMap<string,string>=new Map();
export const studioReturns=()=>returns;
function rememberTurn(note:string,turn:string){
  const next=new Map(returns);
  next.delete(note);
  next.set(note,turn);
  if(next.size>64)next.delete(next.keys().next().value!);
  returns=next;
}
export function acknowledgeStudioTurn(note:KnowledgeNote){
  const id=returns.get(note.id);
  if(!id||!note.studio?.turns.some(t=>t.id===id&&(t.result||t.error||t.stopped)))return;
  const next=new Map(returns);
  next.delete(note.id);
  returns=next;
  for(const cb of listeners)cb();
}
const listeners=new Set<()=>void>();
export const watchStudio=(cb:()=>void)=>{listeners.add(cb);return ()=>{listeners.delete(cb)}};
export const studioJobs=(noteId:string)=>running.get(noteId);
export const studioJob=(noteId:string)=>studioJobs(noteId)?.find(job=>!job.background);
export function fillingItinerary(note:KnowledgeNote){
  const id=note.studio?.activePlanId;
  return !!id&&studioJob(note.id)?.id===id&&!!note.studio?.turns.find(t=>t.id===id)?.filledDays;
}
function announce(id:string,request:string,job?:Job){
  const rows=studioJobs(id)??[];
  const next=rows.filter(row=>row.id!==request);
  if(job)next.push(job);
  if(next.length)running.set(id,next);else running.delete(id);
  for(const cb of listeners)cb();
}
// Acceptance and a late photo preview can land in either order. Change
// only this turn's existing job after the write succeeds. Never recreate
// a completed job or give a different foreground question its slot.
function continuePhotos(saved:KnowledgeNote,request:string){
  const job=studioJobs(saved.id)?.find(j=>j.id===request);
  if(!job||job.background||job.cancelled||saved.studio?.kind!=='travel')return;
  const turn=saved.studio.turns.find(t=>t.id===request);
  if(saved.studio.activePlanId!==request||!saved.projectTripPlan)return;
  if(adoptedPhotoPass(turn))announce(saved.id,request,{...job,background:true});
}
export async function stopStudio(noteId:string,request?:string){
  const job=request?studioJobs(noteId)?.find(j=>j.id===request):studioJob(noteId);
  if(!job||job.cancelled)return;
  announce(noteId,job.id,{...job,cancelled:true});
  if(job.controller)job.controller.abort();
  else await desktopHost()?.stopAssistant?.(job.id);
}
type Recording=boolean|'capture'|{progressTitle:string;block:WorkBlock};
export async function createStudio(blank:KnowledgeNote,text:string,travel:boolean,record:Recording=false,format?:Studio['format'],clips:Studio['clips']=[],card?:SentenceFields,work?:WorkInfo,trip?:TripBrief,original?:KnowledgeNote,media?:TurnMedia){
  const links=media?.links??[];
  const files=chatFiles(blank,media?.imageIds??[]);
  const firstLink=links[0];
  const seed=text.trim()||(firstLink?(firstLink.label===firstLink.url?shareSite(firstLink.url):firstLink.label):undefined)||(files.length?'图片笔记':'');
  if(!seed||seed.length>6000)throw Error('请输入 1 至 6000 字。');
  const first=seed.split('\n')[0].trim();
  // Promote only a standalone title. Keep the complete input in studio.seed.
  const series=seed.split(/\r?\n/);
  const progress=typeof record==='object'?record:undefined;
  const titleLine=record&&!progress&&!card&&(series.length>1||record==='capture')&&captureHeading(seed);
  const name=trip?[trip.destination,trip.days?trip.days+' 天旅行计划':'旅行计划'].join(' · '):card?.design?.title&&(!seed.includes('\n')||first.length>36)?card.design.title:titleLine?first.replace(/^#\s+/,''):first;
  const initial=progress?markdown(progress.block):titleLine?series.slice(1).join('\n').replace(/^\n+/,''):seed;
  const copy=record&&original&&work?.sourceNote?.id===original.id?original:undefined;
  const materials=clips.map(c=>[c.title,c.url,c.body].filter(Boolean).join('\n'));
  const body=media?[text.trim()&&initial,...pastedMarkdown(links,files),...record?materials:[]].filter(Boolean).join('\n\n')+'\n\n':
    copy?copy.body:work?.intake?.pending?.brief?'':record?[card?cardMarkdown(sentenceBlock(card)):initial,...materials].join('\n\n'):seed;
  if(body.length>50000)throw Error('卡片和素材超过笔记长度，请缩短后再试。');
  const draft=record?{manual:true,fromExisting:true}:{};
  const planning=trip?{trip:checkedBrief(trip),planning:true,...trip.start&&trip.days&&{dates:{start:trip.start,days:trip.days}}}:{};
  const note:KnowledgeNote={...blank,body,title:work?.intake?.pending?.title||progress?.progressTitle||(copy?copy.title.slice(0,52)+' · '+(format||'新稿'):name.slice(0,titleLine?60:36)),studio:{...newStudio(seed,travel&&!record),format,clips,...draft,...planning,
    ...record||work?{work:work||{refs:[]}}:{}}};
  if(note.studio?.kind==='travel')note.studio.seedOwner=tripOwner(note.studio);
  if(trip&&note.studio)note.studio.inputOwner=tripOwner(note.studio);
  if(!trip&&note.studio?.work)stampPaper(note.studio.work,readPaper(note),note.revision);
  await mutateKnowledge(library=>{
    if(copy&&!library.notes.some(n=>!n.archivedAt&&n.id===copy.id&&n.revision===copy.revision))throw Error('原稿已变化，请打开最新版本后重试。');
    if(library.notes.some(n=>n.id===note.id)||library.deletedNoteIds?.includes(note.id))throw Error('笔记已创建。');
    library.notes.unshift(note);
  });
  return note;
}
export async function createPastedStudio(blank:KnowledgeNote,text:string,paste:NotePaste,record:boolean,clips:Studio['clips'],work?:WorkInfo,photoBrief?:PhotoPurpose){
  const question=pasteQuestion(text,paste.links,paste.images.length);
  if(record)photoBrief=undefined;
  if(!record){
    if(photoBrief)checkPhotoSet(paste.images);else checkChatImages(paste.images);
    if(question.length>6000)throw Error('文字和链接合计最多 6000 字。');
    if(isLocalOnly(question)||hasSecret(question))throw Error('这条消息仅适合本机保存，请选择「记下」。');
  }
  return withPastedImages(paste.images,async files=>{
    const media=turnMedia(paste.links,files);
    if(media&&photoBrief)media.photoBrief=photoBrief;
    const format=photoBrief&&photoBrief!=='notes'?channelFormat(photoBrief):undefined;
    const note=await createStudio({...blank,attachments:files.map(file=>({...file,inline:true}))},text,false,
      record?'capture':false,format,clips,undefined,work??(photoBrief?{refs:[]}:undefined),undefined,undefined,media);
    return {note,question,media};
  });
}
// Opening an old note is read-only. Materialize its conversation metadata
// inside the first explicit write, never in an effect on mount.
export function inStudio(note:KnowledgeNote):KnowledgeNote{
  if(note.studio){
    const studio=withFlightHistory(note.studio,note.id);
    const plan=note.projectTripPlan;
    const settled=plan&&settledPlan(plan,planResult(studio));
    return settled!==plan||studio!==note.studio?{...note,studio,projectTripPlan:settled}:note;
  }
  const trip=!!note.projectTripPlan;
  return {...note,studio:{...newStudio(note.body||note.title,trip),manual:true,fromExisting:true}};
}
type StudioEdit=(note:KnowledgeNote,studio:Studio,library:KnowledgeLibrary)=>void;
export async function editStudio(id:string,edit:StudioEdit,passive=false,mapSave=false){
  const saved=await mutateStudio(id,lib=>{
    const note=lib.notes.find(n=>n.id===id&&!n.archivedAt);
    if(!note)throw Error(gone);
    note.studio??=inStudio(note).studio!;
    // Apply the edit to the same map the traveller saw, including late rail evidence.
    if(note.projectTripPlan&&note.studio.activePlanId)note.projectTripPlan=settledPlan(note.projectTripPlan,planResult(note.studio));
    edit(note,note.studio,lib);
    reconcilePlaces(note.studio,note.projectTripPlan);
    if(note.projectTripPlan&&note.studio.activePlanId)note.projectTripPlan=settledPlan(note.projectTripPlan,planResult(note.studio));
    note.updatedAt=now();
  },passive,mapSave);
  const updated=saved.notes.find(n=>n.id===id)!;
  if(updated.studio?.activePlanId)continuePhotos(updated,updated.studio.activePlanId);
  return updated;
}
export async function collectTripOriginal(id:string,input:TripCapture,checkTarget?:(library:KnowledgeLibrary)=>void){
  const entry=newOriginal(input);
  const file=input.file&&await saveOutputFile(KNOWLEDGE_FILES,input.file);
  if(file)entry.fileId=file.id;
  const pictures:OutputAttachment[]=[];
  let shared:Awaited<ReturnType<typeof preparePostPhotos>>|undefined;
  try{
    if(input.post){
      if(!entry.url||!entry.guide||!input.guide||shareSite(entry.url)!=='小红书'||input.cards)
        throw Error('请重新读取地点与原笔记。');
      shared=await preparePostPhotos(entry.url,webPictures(input.guide.images,entry.url));
    }else if(entry.guide&&input.guide){
      for(const [i,data] of input.guide.images.entries()){
        pictures.push(await saveOutputFile(KNOWLEDGE_FILES,guidePicture(data,i)));
      }
      entry.guide.imageIds=pictures.map(f=>f.id);
    }
    // Verify the chosen names once more before opening a local transaction.
    // Never hold a library mutation open over a network read.
    const detected=entry.guide?entry.title:file&&input.detected||'';
    const verified=input.cards?.length?await lookupTripPlaces({
      question:captureQuery(entry.body,entry.url||'',detected),kind:'material'
    },desktopHost()?.travelPlaces):undefined;
    const saved=await mutateStudio(id,lib=>{
      checkTarget?.(lib);
      const note=lib.notes.find(n=>n.id===id&&!n.archivedAt);
      if (note?.projectTripPlan && !note.studio) note.studio=inStudio(note).studio;
      const s=note?.studio;
      if(!note||!s||s.kind!=='travel')throw Error('这篇旅行笔记已变更，请重新选择。');
      const originals=s.collected??=[];
      if(entry.guide&&originals.some(c=>c.guide&&c.url===entry.url))
        throw Error('这篇攻略已导入，请在素材或「已收起」中查看。');
      if(originals.some(c=>c.body===entry.body&&c.url===entry.url&&(!file?!c.fileId:
        file.sha256&&note.attachments.some(f=>f.id===c.fileId&&f.sha256===file.sha256))))
        throw Error('这份原件已在素材收集站。');
      originals.unshift(entry);
      if(file)note.attachments.push(file);
      note.attachments.push(...pictures);
      const places=studioPlaces(s);
      if(input.post&&shared&&entry.guide&&entry.url){
        entry.guide.imageIds=shared.attachGuide(note);
        entry.placeKeys=[...applyPostCards(note,s,input.post,entry.url,input.post.rows,shared,true)];
      }else if(input.cards?.length){
        const chosen=new Set(input.cards);
        const hits=capturePlaces(entry.body,entry.url||'',detected,places,verified?.rows);
        for(const p of hits)if(chosen.has(JSON.stringify([p.name,p.region])))linkOriginal(s,entry.id,p,places);
        if(entry.placeKeys?.length!==chosen.size)throw Error(verified?.unavailable?'暂时连不上在线地点库，请重试或只保存原件。':'地点匹配有变化，请重新选择。');
      }else if(!input.cards){
        const hit=matchOriginal(entry,places,tripBrief(s,note.projectTripPlan).destination);
        if(hit)linkOriginal(s,entry.id,hit,places);
      }
      note.deferStoryAnalysis=true;
      note.updatedAt=now();
    });
    const result=saved.notes.find(n=>n.id===id)!;
    await shared?.finish(result);
    return result;
  }catch(e){
    await shared?.rollback();
    if(file)await removeOutputFile(KNOWLEDGE_FILES,file.id).catch(()=>{});
    await Promise.allSettled(pictures.map(f=>removeOutputFile(KNOWLEDGE_FILES,f.id)));
    throw e;
  }
}
export function archiveTripOriginal(id:string,source:string,archive:boolean){
  return editStudio(id,(_,s)=>{
    const entry=s.collected?.find(c=>c.id===source);
    if(!entry)throw Error('素材已移除。');
    if(archive)entry.archived=true;else delete entry.archived;
  });
}
export function attachTripPlace(id:string,source:string,place:StudioPlace){
  return editStudio(id,(_,s)=>linkOriginal(s,source,place,studioPlaces(s)));
}
export async function startFromNote(note:KnowledgeNote,travel:boolean){
  await mutateKnowledge(lib=>{
    const current=lib.notes.find(n=>n.id===note.id&&!n.archivedAt);
    if(!current)throw Error(gone);
    if(current.revision!==note.revision)throw Error('正文已有更新，请先保存并重试。');
    current.studio??={...newStudio(current.body||current.title,travel),manual:true,fromExisting:true,...!travel&&{work:{refs:[]}}};
    if(current.studio.work)stampPaper(current.studio.work,readPaper(current),current.revision);
  },note.id);
}
function saveText(note:KnowledgeNote,title:string,body:string,files?:OutputAttachment[]){
  const attachments=files?.length?[...note.attachments,...files.map(file=>({...file,inline:true}))]:undefined;
  Object.assign(note,updateNote(note,{title,body,attachments},now()));
}
function saveLinked(note:KnowledgeNote,studio:Studio,title:string,base:string,extra=documentAppendix(studio),files?:OutputAttachment[]){
  const body=[base,extra].filter(Boolean).join('\n\n');
  if(body.length>50000)throw Error('手册超过 5 万字。请先缩短补充内容，原有行程与文档已保留。');
  saveText(note,title,body,files);
  studio.generated={title:note.title,body,...extra&&{appendixSize:extra.length}};
}
export function writeStudioAppendix(note:KnowledgeNote,extra:string){
  return editStudio(note.id,(current,studio)=>{
    const plan=current.projectTripPlan;
    if(!plan||!linkedGuide(current)||current.revision!==note.revision||
      plan.revision!==note.projectTripPlan?.revision||studio.activePlanId!==note.studio?.activePlanId)
      throw Error('行程或正文已有修改，请核对后重试。');
    // Leave the saved itinerary byte-for-byte intact, including older versions.
    const old=documentAppendix(studio);
    const base=old?current.body.slice(0,-old.length).replace(/\n\n$/,''):current.body;
    saveLinked(current,studio,current.title,base,extra.trimEnd());
  });
}
// Edit the plan projection, leaving the source reply and unsynced prose intact.
// Validate the target field, so tabbing from one field to the next never loses
// the second change to a save of the first one.
export type PaperField='title'|'preface'|{day:string};
export function writePaperField(note:KnowledgeNote,field:PaperField,was:string,value:string){
  const next=field==='preface'?value.trim():value.replace(/[\r\n]+/g,' ').trim();
  return editStudio(note.id,(current,s)=>{
    const plan=current.projectTripPlan,linked=!!plan&&linkedGuide(current);
    const result=planResult(s),day=typeof field==='object'?plan?.days.find(d=>d.id===field.day):undefined;
    const initial=field==='title'?current.title:field==='preface'?guideHeader(plan,result).lead:day?.title;
    if(initial!==was||note.studio?.activePlanId!==s.activePlanId||field!=='title'&&!linked)
      throw Error('原文已更新，你的输入仍在这里。请先核对原文。');
    if(!next&&field==='title')throw Error('请写下笔记标题。');
    if(next===initial)return;
    if(linked){
      if(field==='title')plan.title=next;
      else if(field==='preface')plan.preface=next;
      else if(day)day.title=next;
      plan.revision++;
      saveLinked(current,s,plan.title,manualBody(plan,result));
    }else{
      saveText(current,next,current.body);
      s.manual=true;
    }
  });
}
export function writeStudioText(note:KnowledgeNote,title:string,body:string,resume=false,files?:OutputAttachment[]){
  if(note.title!==title&&note.body===body)return writePaperField(note,'title',note.title,title);
  return editStudio(note.id,(current,studio)=>{
    if(current.revision!==note.revision)throw Error('另一处刚修改了正文。已保留你的编辑，请核对当前版本。');
    saveText(current,title,body,files);
    studio.manual=!(resume&&(studio.generated?studio.generated.body===current.body&&studio.generated.title===current.title:current.body===studio.seed));
  });
}
function installDraft(note:KnowledgeNote,studio:Studio,turn:StudioTurn){
  const result=turn.result;
  if(!result)return;
  if(turn.planSection||result.planning?.section)throw Error('请在行程预览中核对并采用这段安排。');
  const s=result.shape;
  const travel=turn.mode==='plan';
  if(travel?(!s.days.length||s.days.some(d=>!d.events.length)||result.review?.left.some(q=>q.level>=40)):!s.document)return;
  if(turn.applied)throw Error('该版本已经用过，请从当前稿继续修改。');
  turn.previous={title:note.title,body:note.body,manual:studio.manual||!canSync(note),
    ...studio.generated?.appendixSize&&{appendixSize:studio.generated.appendixSize}};
  if(travel){
    turn.priorPlan=note.projectTripPlan;
    note.projectTripPlan=planFromResult(result,note.projectTripPlan,studio);
    const keep=retainedDays(turn.priorPlan,turn);
    turn.retainedOrigins=retainedOrigins(studio,keep);
    preserveStops(turn.priorPlan,result,note.projectTripPlan,keep);
    turn.planRevision=note.projectTripPlan.revision;
    studio.activePlanId=turn.id;
    studio.dates=undefined;
  }
  const body=travel?manualBody(note.projectTripPlan!,result):s.document;
  const title=s.title||note.title;
  saveLinked(note,studio,title,body,travel&&!turn.previous.manual?documentAppendix(studio):'');
  studio.manual=false;turn.applied=true;
}
export function applyDraft(note:KnowledgeNote,id:string) {
  return editStudio(note.id,(current,studio)=>{
    if(current.revision!==note.revision||current.projectTripPlan?.revision!==note.projectTripPlan?.revision)throw Error('原稿刚刚更新，请先核对。');
    const turn=studio.turns.find(t=>t.id===id);
    if(turn)installDraft(current,studio,turn);
  });
}
export function undoDraft(note:KnowledgeNote){
  return editStudio(note.id,(current,studio)=>{
    const turn=[...studio.turns].reverse().find(t=>t.applied);
    if(!turn?.previous||current.revision!==note.revision||current.body!==studio.generated?.body||current.title!==studio.generated?.title)
      throw Error('成稿后正文已经更改，请在原稿中核对。');
    if(documentAppendix(studio)!==documentAppendix({ ...studio,generated:turn.previous }))
      throw Error('手册已有新内容，已保留你添加的标题和卡片。');
    if(turn.mode==='plan'){
      if(current.projectTripPlan?.revision!==turn.planRevision)throw Error('日程已有手动修改，已保留最新安排。');
      const rev=current.projectTripPlan?.revision??0;
      current.projectTripPlan=turn.priorPlan&&{...turn.priorPlan,revision:rev+1};
      const restored=[...studio.turns].reverse().find(t=>t.id!==turn.id&&t.mode==='plan'&&t.applied);
      studio.activePlanId=restored?.id;
      if(restored&&turn.priorPlan?.revision===restored.planRevision)restored.planRevision=rev+1;
    }
    saveText(current,turn.previous.title,turn.previous.body);
    turn.applied=false;studio.generated=turn.previous;
    studio.manual=turn.previous.manual;
  });
}
export type Membership=Pick<WorkInfo,'owner'|'refs'>;
function changeMembership(note:KnowledgeNote,s:Studio,work?:Membership){
  if(!work)return;
  const scope=(x?:WorkInfo)=>JSON.stringify([x?.owner,x?.refs||[]]);
  if(scope(note.studio?.work)!==scope(s.work))throw Error('项目或参考资料已有修改，请重开后再选择。');
  if(s.work?.intake?.pending&&JSON.stringify(s.work.owner)!==JSON.stringify(work.owner))throw Error('请先处理未同步的工作安排。');
  const initial=!s.work;
  const personal=s.kind==='travel'&&!s.work?.owner&&!s.membershipRevision&&work.owner?tripOwner(s):undefined;
  if(scopeKey(s.work?.owner)!==scopeKey(work.owner)){
    if(s.kind==='note'){
      if(studioJob(note.id))throw Error('请等本轮结束或停止后再变更所属项目。');
      bindConversation(s,work.owner);
      if(s.work)switchWorkBinding(s.work,work.owner);
    }
    if(s.kind==='note'||s.work)s.membershipRevision=(s.membershipRevision??0)+1;
  }
  s.work={...s.work,owner:work.owner,refs:work.refs};
  // The first confirmed owner keeps personal preferences whichever picker
  // was used. Later moves must not import turns from a previous project.
  if(personal)for(const t of s.turns)if(t.tripOwner===personal)t.tripOwner=tripOwner(s);
  if(personal&&(!s.seedOwner||s.seedOwner===personal))s.seedOwner=tripOwner(s);
  if(personal&&s.trip&&(!s.inputOwner||s.inputOwner===personal))s.inputOwner=tripOwner(s);
  if(initial&&s.kind==='note')stampPaper(s.work,readPaper(note),note.revision);
  if(s.kind==='travel'&&(work.owner||work.refs.length))settleProposal(s,work);
}
export function stageIntake(note:KnowledgeNote,intake:NonNullable<WorkInfo['intake']>,refs:WorkInfo['refs']){
  const batch=intake.pending!;
  return editStudio(note.id,(current,s)=>{
    if(current.revision!==note.revision||s.kind!=='note'||studioJob(note.id)||s.work?.pending||
       s.work?.intake&&!s.work.intake.pending||JSON.stringify(note.studio?.work?.intake)!==JSON.stringify(s.work?.intake))
      throw Error('笔记或工作安排已有变化，请重新打开核对。');
    if(s.work?.production?.approval?.marks.length)throw Error('请先处理成品批注。');
    if(batch.newGroup)intake.unboundTurns=s.work?.intake?.unboundTurns??s.turns.filter(t=>!t.memoryOmitted&&!turnScope(t,s)).map(t=>t.id);
    changeMembership(note,s,{owner:{project:batch.project,sub:batch.sub},refs});
    if(s.work?.intake&&!s.work.intake.pending)throw Error('这篇笔记在所属项目已有分工，请先查看原任务。');
    if(s.work?.production?.approval?.marks.length)throw Error('目标项目仍有成品批注，请先处理。');
    s.work!.intake=intake;
  });
}
export function linkStudioProject(note:KnowledgeNote,work:Membership,preview=note.studio,links?:ConnectionEdit,decision?:StudioTurn){
  return editStudio(note.id,(current,s,lib)=>{
    const last=s.turns.at(-1);
    if(decision&&(!last?.projectProposal||last.projectDecision||s.work||current.specProjectId||
      current.revision!==note.revision||last.id!==decision.id||studioJob(note.id)||
      JSON.stringify(last.projectProposal)!==JSON.stringify(decision.projectProposal)))
      throw Error('项目候选已变化，请重新打开核对。');
    if(links){
      if(current.revision!==note.revision)throw Error('笔记已修改，请重新打开后核对关联。');
      applyConnections(current,lib.notes,links);
      // A shortcut-only save never rebinds project memory, even if a second
      // window just changed the owner while this picker was open.
      if(scopeKey(preview?.work?.owner)===scopeKey(work.owner)&&JSON.stringify(preview?.work?.refs??[])===JSON.stringify(work.refs))return;
    }
    // Saving the editor before linking may have refreshed the note after
    // the picker opened. Never include a new answer without review.
    if(scopeKey(preview?.work?.owner)!==scopeKey(s.work?.owner)||
      JSON.stringify(preview?.work?.refs??[])!==JSON.stringify(s.work?.refs??[]))throw Error('项目或参考资料已有修改，请重开后再选择。');
    if(work.owner&&scopeKey(work.owner)!==scopeKey(s.work?.owner)){
      if(s.kind==='travel'&&(JSON.stringify(tripInputs(preview,note.projectTripPlan))!==JSON.stringify(tripInputs(s,current.projectTripPlan))||
          JSON.stringify(preview?.favorites)!==JSON.stringify(s.favorites)||(note.projectTripPlan?.revision??0)!==(current.projectTripPlan?.revision??0)))
        throw Error('旅行条件、收藏或行程已变化，请重新打开后核对。');
      const expected=preview?conversationInputs(preview,work.owner):[];
      if(JSON.stringify(expected)!==JSON.stringify(conversationInputs(s,work.owner)))
        throw Error('会话内容或归属已变化，请重新打开后核对。');
    }
    changeMembership(note,s,work);
    settleProposal(s,work);
  });
}
function settleProposal(s:Studio,work:Membership){
  const last=s.turns.at(-1);
  if(!last?.projectProposal)return;
  last.projectDecision=work.owner?'linked':work.refs.length?'referenced':'dismissed';
  delete last.projectProposal;
}
function saveBrief(note:KnowledgeNote,s:Studio,info:TripBrief){
  if((note.studio?.briefRevision??0)!==(s.briefRevision??0))throw Error('旅行条件已有更新，请核对后再修改。');
  s.trip=checkedBrief(info);
  s.inputOwner=tripOwner(s);
  s.briefRevision=(s.briefRevision||0)+1;
  s.dates=info.start&&info.days?{start:info.start,days:info.days}:undefined;
}
export function updateBrief(note:KnowledgeNote,info:TripBrief,work?:Membership){
  const plan=note.projectTripPlan;
  if(plan){
    if(!info.start&&plan.schedule?.startDate)throw Error('已有按日期安排的活动，请保留或调整出发日期。');
    const days=info.days??plan.days.length;
    if(info.start&&(days!==plan.days.length||info.start!==plan.schedule?.startDate))
      return setStudioPlan(note,(_,s)=>changeMembership(note,s,work),{start:info.start,days},info);
    if(!info.start&&days!==plan.days.length)return setStudioPlan(note,(p,s)=>{
      changeMembership(note,s,work);
      resizeDays(p,days);
      if(p.schedule)p.schedule.dayCount=days;
    },undefined,info);
  }
  return editStudio(note.id,(current,s)=>{
    if(plan?.revision!==current.projectTripPlan?.revision)throw Error('行程已有修改，请核对后重试。');
    changeMembership(note,s,work);
    saveBrief(note,s,info);
  });
}
function checkVersion(current:KnowledgeNote,note:KnowledgeNote){
  if(current.revision!==note.revision||current.projectTripPlan?.revision!==note.projectTripPlan?.revision||
    current.studio?.activePlanId!==note.studio?.activePlanId||current.studio?.planning!==note.studio?.planning)
    throw Error('行程或正文已有修改，请核对后重试。');
}
// This is a publication preference. Do not reflow stops, trigger enrichment,
// or bump the body/plan versions of an in-flight itinerary.
export async function setJournalLayout(note:KnowledgeNote,layout:JournalLayout){
  if(note.studio?.kind!=='travel'||journalLayout(layout).id!==layout)throw Error('请选择旅行手记版式。');
  const source=note.studio;
  const library=await mutateStudio(note.id,lib=>{
    const current=lib.notes.find(n=>n.id===note.id&&!n.archivedAt);
    if(!current||current.studio?.kind!=='travel'||tripOwner(current.studio)!==tripOwner(source))throw Error('旅行归属已变更，请重新打开手记。');
    const s=current.studio;
    if(s.journalLayout===layout)return;
    if(s.journalLayout!==source.journalLayout)throw Error('手记版式已更改，请重新选择。');
    s.journalLayout=layout;
    current.updatedAt=now();
  });
  const saved=library.notes.find(n=>n.id===note.id&&!n.archivedAt);
  if(saved?.studio?.journalLayout!==layout)throw Error('版式未保存，请重试。');
  return saved;
}
// Manual adoption requires a complete proposal. Both paths write to the
// editable plan, leaving publication as a separate action.
export function acceptItinerary(note:KnowledgeNote,id:string){
  return editStudio(note.id,(current,s)=>{
    checkVersion(current,note);
    const t=s.turns.find(x=>x.id===id);
    if(!t||t.mode!=='plan'||t.applied||t.stopped||t.dismissed)throw Error('未找到可采用的行程建议。');
    const proposal=t.result??t.candidates;
    if(!proposal||proposal.mode!=='plan'||proposal.unstructured||t.error)throw Error('还没有可采用的行程建议。');
    // An independently edited guide can coexist with a previously reviewed
    // plan change. Empty plans must still match the originating note exactly.
    const existing=current.projectTripPlan?.days.some(d=>d.items.length);
    if(proposal.noteId!==current.id||proposal.requestId!==id||!proposal.sourceIds?.includes(current.id+'@'+proposal.revision)||
        proposal.revision!==current.revision&&!(existing&&s.manual))
      throw Error('建议来源或笔记版本已变，请核对后重新排。');
    const shown=note.studio?.turns.find(v=>v.id===id);
    const viewed=shown?.result??shown?.candidates;
    if(!viewed||JSON.stringify(viewed.shape.days)!==JSON.stringify(proposal.shape.days)||
      viewed.shape.start!==proposal.shape.start||JSON.stringify(viewed.planning?.section)!==JSON.stringify(proposal.planning?.section))
      throw Error('建议的时段刚刚更新，请核对后再采用。');
    const issue=checkProposal(s,current.projectTripPlan,{...t,result:proposal});
    if(issue)throw Error(issue);
    installItinerary(current,s,t,proposal);
  });
}
function installItinerary(current:KnowledgeNote,s:Studio,t:StudioTurn,proposal:StudioResult,fill=false){
    const prior=current.projectTripPlan;
    const refresh=!fill&&linkedGuide(current);
    const keep=fill?new Set<number>():retainedDays(prior,t);
    if(!fill){
      t.retainedOrigins=retainedOrigins(s,keep);
      if(prior?.days.some(d=>d.items.length))t.fillItinerary=false;
    }
    const projected=onTripCalendar(proposal);
    const next=planFromResult(projected,prior,s,t.filledDays);
    preserveStops(prior,projected,next,keep);
    if(t.planSection){
      next.title=prior?.title||current.title;
      for(const [i,d] of next.days.entries())if(!prior?.days[i]&&!d.items.length)next.days[i]=newTripDay();
    }
    if(!t.filledDays){
      t.previous={title:current.title,body:current.body,manual:!canSync(current),appendixSize:s.generated?.appendixSize};
      t.priorPlan=prior;
      t.previousDates=s.dates;
      t.previousPlanning=s.planning;
    }
    if(fill&&proposal.planning){
      const count=next.days.length,total=projected.planning!.total;
      // Reserve the entire trip window once. Missing days have no activities,
      // and later receipts keep every existing day ID and accepted item.
      for(let i=count;i<total;i++)next.days.push(prior?.days[i]??newTripDay());
      next.schedule={...next.schedule!,...prior?.schedule,startDate:projected.shape.start||undefined,dayCount:total};
      next.title=prior?.title||current.title||next.title;
      if(prior?.preface)next.preface=prior.preface;
      if(prior?.hiddenSourceIds)next.hiddenSourceIds=prior.hiddenSourceIds;
      if(count<total)t.filledDays=count;else delete t.filledDays;
    }else if(prior&&s.activePlanId&&current.title!==s.turns.find(o=>o.id===s.activePlanId)?.result?.shape.title)next.title=current.title;
    t.planRevision=next.revision;
    t.applied=true;
    delete s.lastAdjustment;
    s.activePlanId=t.id;s.planning=!refresh;s.dates=undefined;
    for(const other of s.turns)if(other.mode==='plan'&&!other.applied&&other.at<=t.at)other.dismissed=true;
    current.projectTripPlan=next;
    // Replacing a linked plan also replaces its generated projection in the
    // same versioned write. A draft or an independently edited body stays put.
    if(refresh){
      next.title=current.title;
      saveLinked(current,s,current.title,manualBody(next,planResult(s)));
    }
}

// Bind the user's permission to this turn and this exact snapshot. Rechecks,
// retries and late photos must never reapply a plan the author has undone.
function fillEmptyItinerary(current:KnowledgeNote,s:Studio,t:StudioTurn,initial:KnowledgeNote,library:KnowledgeLibrary){
  const proposal=t.result??t.candidates;
  const plan=current.projectTripPlan,filled=t.filledDays??0;
  if(!t.fillItinerary||t.applied&&!filled||t.dismissed||t.stopped||t.error||s.turns.at(-1)?.id!==t.id||
    !proposal?.planning||proposal.unstructured||proposal.shape.days.length<=filled||
    proposal.mode!=='plan'||proposal.requestId!==t.id||proposal.noteId!==current.id||proposal.revision!==current.revision||
    !proposal.sourceIds?.includes(current.id+'@'+current.revision)||!filled&&proposal.planning.scheduled||proposal.planning.fixed||
    current.revision!==initial.revision||current.body!==initial.body||current.title!==initial.title||
    s.generated||s.localGuide||checkProposal(s,plan,{...t,result:proposal},'fill'))return;
  const project=s.work?.owner?.project;
  if(project){
    const owner=projectTripNote(library,project);
    if(owner?.projectTripPlan&&owner.projectTripPlan!==plan)return;
  }
  const {total}=proposal.planning,section=t.planSection;
  const windowDays=section?.tripDays??total,windowStart=section?section.tripStart:proposal.shape.start;
  if(filled){
    if(!t.applied||!plan||s.activePlanId!==t.id||!s.planning||t.planRevision!==plan.revision||
       plan.days.length!==total||(plan.schedule?.startDate??'')!==proposal.shape.start)return;
  }else if(s.activePlanId||plan?.revision!==initial.projectTripPlan?.revision)return;
  if(plan?.days.slice(filled).some(d=>d.items.length||d.title||d.allowance||d.advice||d.routeCard)||
     plan?.schedule?.startDate&&plan.schedule.startDate!==windowStart||
     plan?.schedule?.dayCount&&plan.schedule.dayCount!==windowDays)return;
  const selected=section?itinerarySelection(s,tripBrief(s,plan).destination,section).length:new Set(t.selectedKeys).size;
  if(s.favorites.length){
    const visits=new Set(proposal.shape.days.flatMap(d=>d.events.filter(e=>e[2]==='visit').map(e=>e[7])));
    if(proposal.planning.selected!==selected||!section&&!selected||
        selected&&proposal.shape.days.length===total&&!proposal.shape.places.slice(0,selected).some(p=>visits.has(p[0]))&&
        !/(?:不用|不要|无需|别|不必|不需要)(?:再)?推荐|只按(?:我|这|以下)|不按收藏/.test(t.question))return;
  }
  installItinerary(current,s,t,proposal,true);
  return true;
}

function applyLastDraft(current:KnowledgeNote,s:Studio,initial:StudioTurn,note:KnowledgeNote,library:KnowledgeLibrary){
  const last=s.turns.at(-1),shown=note.studio?.turns.at(-1);
  if(!initial.fillItinerary||!acceptsLastDraft(initial.question)||last?.mode!=='plan'||last.id!==shown?.id||
     last.error||last.reference||last.work||last.workspace||!last.selectedKeys||!last.tripOwner)return false;
  const preview=last.result??last.candidates;
  if(!preview||preview.shape.days.length!==preview.planning?.total||preview.revision!==current.revision||
    JSON.stringify(preview.shape.days)!==JSON.stringify((shown?.result??shown?.candidates)?.shape.days))return false;
  if(last.planSection&&!/按这个|按刚才|照这个|确认|采用这版|填入行程|写入行程|排进去|排进行程/.test(initial.question))return false;
  const prior=last.fillItinerary;
  last.fillItinerary=true;
  if(last.planSection){
    last.fillItinerary=false;
    if(last.applied||last.stopped||last.dismissed||preview.noteId!==current.id||preview.requestId!==last.id||
      checkProposal(s,current.projectTripPlan,{...last,result:preview}))return false;
    installItinerary(current,s,last,preview);
  }else if(!fillEmptyItinerary(current,s,last,note,library)){
    last.fillItinerary=prior;
    return false;
  }
  const answer='已按上一版建议填入 '+preview.shape.days.length+' 天行程。';
  s.turns.push({id:initial.id,mode:'note',channel:'travel',question:initial.question,at:initial.at,
    tripOwner:tripOwner(s),acceptedDraftId:last.id,result:{mode:'note',requestId:initial.id,noteId:current.id,
      revision:current.revision,at:initial.at,sourceIds:[],raw:'',stats:[],
      shape:{answer,document:'',title:'',area:'',assumptions:[],check:[],sources:[],profiles:[],places:[],
        start:'',days:[],legs:[],flights:[],tables:[]}}});
  return true;
}

export function undoFilledItinerary(note:KnowledgeNote){
  return editStudio(note.id,(current,s)=>{
    checkVersion(current,note);
    const t=s.turns.find(v=>v.id===s.activePlanId);
    if(!t?.applied||!t.fillItinerary||!s.planning||s.generated||!sameTripOwner(s,t)||
      t.planRevision!==current.projectTripPlan?.revision||t.basedOnBrief!==(s.briefRevision||0))
      throw Error('行程已有变动，已保留当前安排。');
    current.projectTripPlan=t.priorPlan&&{...t.priorPlan,revision:t.planRevision!+1};
    s.activePlanId=undefined;s.planning=t.previousPlanning;s.dates=t.previousDates;
    t.applied=false;t.fillItinerary=false;t.basedOnPlan=current.projectTripPlan?.revision??0;
    delete t.filledDays;
  });
}
export const linkedGuide=(note:KnowledgeNote)=>!!note.projectTripPlan&&!note.studio?.planning&&
  !!(note.studio?.activePlanId||note.studio?.localGuide)&&canSync(note);
export function reconnectGuide(note:KnowledgeNote,keepDuration:boolean,options:ShiftOptions={}){
  return editStudio(note.id,(current,s)=>{
    checkVersion(current,note);
    const diff=detachedTime(current),plan=current.projectTripPlan;
    if(!diff||!plan)throw Error('这条安排已有变动，请重新查看差异。');
    const extra=documentAppendix(s);
    rescheduleDay(plan,diff.item,diff.day,diff.start,keepDuration?diff.originalMinutes:diff.minutes,false,true,options);
    s.beforeGuide={title:current.title,body:current.body};
    s.manual=false;s.localGuide=!s.activePlanId;
    plan.title=current.title;plan.revision++;
    saveLinked(current,s,current.title,manualBody(plan,planResult(s)),extra);
  });
}
export function publishGuide(note:KnowledgeNote,keepOld=false){
  return editStudio(note.id,(current,s)=>{
    checkVersion(current,note);
    if(fillingItinerary(current))throw Error('行程还在编排中。请等排完，或先停止再生成文档。');
    const plan=current.projectTripPlan;
    if(!plan?.days.some(d=>d.items.length))throw Error('请先把地点或交通加入行程。');
    if(linkedGuide(current))return;
    const separate=!canSync(current)&&!!current.body;
    if(separate&&!keepOld)throw Error('你有独立编辑的正文，请确认保留原文后再生成。');
    if(detachedTime(current))throw Error('正文的时间与行程不一致，请先核对这项变更。');
    if(separate)s.beforeGuide={title:current.title,body:current.body};
    delete s.lastAdjustment;
    s.planning=false;s.manual=false;s.localGuide=!s.activePlanId;
    const extra=[separate&&s.generated?'':separate?current.body:documentAppendix(s),...s.pendingCards||[]].filter(Boolean).join('\n\n');
    saveLinked(current,s,plan.title||current.title,manualBody(plan,planResult(s)),extra);
    delete s.pendingCards;
  });
}
export async function addNoteMedia(note:KnowledgeNote,file:File){
  const saved=await saveOutputFile(KNOWLEDGE_FILES,file);
  return editStudio(note.id,current=>{
    if(current.attachments.some(f=>f.id===saved.id))return;
    Object.assign(current,updateNote(current,{title:current.title,body:current.body,attachments:[...current.attachments,saved]},now()));
  });
}
export function saveGuideText(note:KnowledgeNote,title:string,lead:string,extra:string,files?:OutputAttachment[]){
  return editStudio(note.id,(current,s)=>{
    checkVersion(current,note);
    const plan=current.projectTripPlan;
    if(!plan||!linkedGuide(current))throw Error('行程关联已有变化，请核对后再编辑。');
    if(!title.trim())throw Error('请填写文档标题。');
    const editLead=guideHeader(plan,planResult(s)).lead!==lead;
    if(plan.title!==title.trim()||editLead){
      plan.title=title.trim();
      if(editLead)plan.preface=lead;
      plan.revision++;
    }
    saveLinked(current,s,plan.title,manualBody(plan,planResult(s)),extra.trimEnd(),files);
  });
}
function syncTripPlace(current:KnowledgeNote,s:Studio,key:string,previous?:StudioPlace){
  const place=studioPlaces(s).find(p=>p.key===key);
  if(!place)return;
  linkDestination(s,place,previous);
  const plan=current.projectTripPlan;
  if(!previous||!plan||!refreshScheduledPlace(plan,previous,place))return;
  delete s.lastAdjustment;
  if(linkedGuide(current))saveLinked(current,s,current.title,manualBody(plan,planResult(s)));
}
// A post is one user action. Check every target and write the selected
// places together. A changed card aborts the batch and releases staged files.
function applyPostCards(current:KnowledgeNote,s:Studio,scope:Pick<PlaceDraft,'brief'|'membership'>,url:string,
  rows:PostRow[],pictures:Awaited<ReturnType<typeof preparePostPhotos>>,materialOnly=false){
  const before=studioPlaces(s),keys=new Set<string>();
  for(const {entry,target,photos,ambiguous,handPicked} of rows){
    const match=postPlace(entry,before,target);
    if(ambiguous||match?.key!==target?.key)throw Error('地点匹配已有变化，请重新核对。');
    const prior=target&&structuredClone(before.find(p=>p.key===target.key));
    if(target&&(!prior||!postPlace(entry,before,prior)))throw Error('地点已更新，请重新核对。');
    const fields={...entry.fields,name:target?.name||entry.fields.name,url};
    const key=keepCapturedPlace(s,before,{brief:scope.brief,membership:scope.membership,
      target,fields,subject:entry.subject,supplementOnly:true,materialOnly});
    if(keys.has(key))throw Error('两行资料指向同一地点，请只选择其中一行。');
    keys.add(key);
    const saved=s.userPlaces?.find(p=>p.key===key);
    pictures.apply(current,saved,prior,true,photos);
    rememberPhotoChoice(saved?.capture?.album,url,handPicked);
    syncTripPlace(current,s,key,prior);
  }
  return keys;
}
export async function saveTripPost(id:string,scope:Pick<PlaceDraft,'brief'|'membership'>,url:string,
  rows:PostRow[],photos:PhotoEdit['add']){
  if(!rows.length)throw Error('请先选择地点。');
  const pictures=await preparePostPhotos(url,photos);
  let keys:Set<string>;
  let note:KnowledgeNote;
  try{
    note=await editStudio(id,(current,s)=>{
      keys=applyPostCards(current,s,scope,url,rows,pictures);
    },false,true);
  }catch(error){await pictures.rollback();throw error}
  await pictures.finish(note);
  const visible=studioPlaces(note.studio!);
  return [...keys!].map(key=>visible.find(p=>p.key===key)!);
}

export async function saveTripPlace(id:string,draft:PlaceDraft,reading?:Promise<PlaceClip>,album?:PhotoEdit){
  const pictures=await preparePlacePhotos(album);
  let key='',note:KnowledgeNote;
  try{
    note=await editStudio(id,(current,s)=>{
      const before=studioPlaces(s);
      // User-place records may be mutated in place. Snapshot just the
      // selected record, never the rest of the trip or past revisions.
      const selected=draftPlace(draft,before)??draft.target;
      const prior=selected&&structuredClone(selected);
      key=keepCapturedPlace(s,before,draft);
      pictures.apply(current,s.userPlaces?.find(p=>p.key===key),prior);
      syncTripPlace(current,s,key,prior);
    },false,true);
  }catch(error){await pictures.rollback();throw error}
  await pictures.finish(note);
  const place=studioPlaces(note.studio!).find(p=>p.key===key)!;
  const url=place.capture?.url;
  if(reading&&url)void reading.then(async clip=>{
    const single=clip.entries?.filter(row=>postPlace(row,[],place));
    if(clip.entries&&single?.length!==1)return;
    const {fields,warning,images,origins}=single?.length?{...clip,...single[0]}:clip;
    if(warning||!fields.name)return;
    const late=await preparePlacePhotos(images?.length?{add:webPictures(images,url,origins).map(p=>
      single?.length?{...p,shared:true,credit:'小红书 · 原笔记配图'}:p),remove:[]}:undefined);
    try{
      const updated=await mutateStudio(id,library=>{
        const current=library.notes.find(n=>n.id===id&&!n.archivedAt),s=current?.studio;
        if(!current||s?.kind!=='travel'||(s.briefRevision??0)!==(draft.brief??0)||(s.membershipRevision??0)!==(draft.membership??0))return;
        const available=studioPlaces(s);
        const prior=structuredClone(available.find(p=>p.key===key));
        const source=single?.[0]??clip;
        if(!prior||source.subject&&!postPlace(source,available,prior))return;
        const saved=finishCapturedPlace(s,place,source.subject?{...fields,name:prior.name}:fields,prior);
        late.apply(current,saved,undefined,true);
        if(saved){syncTripPlace(current,s,key,prior);current.updatedAt=now()}
      },true,true);
      await late.finish(updated.notes.find(n=>n.id===id));
    }catch(error){await late.rollback();throw error}
  }).catch(()=>{/* Retain the confirmed card if the optional lookup fails. */});
  return place;
}
export function setFavorite(id:string,key:string,value:boolean,source?:{place:StudioPlace;brief?:number}){
  return editStudio(id,(_,s)=>{
    if(value&&source?.place.added){
      if(s.kind!=='travel'||source.place.key!==key||(s.briefRevision??0)!==(source.brief??0))
        throw Error('旅行条件已变化，请重新搜索。');
      keepPlace(s,source.place);
      linkDestination(s,source.place);
    }
    if(value&&!s.favorites.includes(key))s.favorites.push(key);
    if(!value)s.favorites=s.favorites.filter(k=>k!==key);
  });
}
export const canSync=(note:KnowledgeNote)=>!!note.studio&&!note.studio.manual&&(
  note.studio.generated?note.studio.generated.body===note.body&&note.studio.generated.title===note.title:note.body===note.studio.seed);
function resizeDays(plan:TripPlan,count:number){
  if(!Number.isInteger(count)||count<1||count>60)throw Error('请设置 1 至 60 天的日期。');
  if(plan.days.slice(count).some(d=>d.items.length))throw Error('缩短后会移除已有安排，请先把这些项目移至保留的日期。');
  plan.days=Array.from({length:count},(_,i)=>plan.days[i]||newTripDay());
}
export function setStudioPlan(note:KnowledgeNote,change:(plan:TripPlan,studio:Studio)=>void,dates?:{start:string;days:number},trip?:TripBrief){
  const version=note.projectTripPlan?.revision??0;
  return editStudio(note.id,(current,s)=>{
    if((current.projectTripPlan?.revision??0)!==version)throw Error('行程已更新，请在最新日程上修改。');
    const pick=dates||tripWindow(s,current.projectTripPlan);
    const count=pick?.days??1;
    if(!Number.isInteger(count)||count<1||count>60)throw Error('请设置 1 至 60 天的日期。');
    const plan=current.projectTripPlan??{title:note.title,ideas:[],days:Array.from({length:count},()=>newTripDay()),
      schedule:{startDate:pick?.start,dayCount:count,automaticIds:[],heldIdeaIds:[]},revision:0};
    delete s.lastAdjustment;
    change(plan,s);
    if(trip)saveBrief(note,s,trip);
    if(s.trip?.where){
      const keys=new Set(plan.days.flatMap(d=>d.items.map(t=>t.journey?.placeKey)));
      for(const place of s.userPlaces??[])if(keys.has(place.key))linkDestination(s,place);
    }
    if(dates){
      if(!/^\d{4}-\d\d-\d\d$/.test(dates.start)||!Number.isFinite(Date.parse(dates.start+'T12:00Z'))||new Date(dates.start+'T12:00Z').toISOString().slice(0,10)!==dates.start)throw Error('请选择有效的出发日期。');
      const changed=plan.schedule?.startDate!==dates.start;
      if(changed&&plan.days.some(d=>d.items.some(t=>t.confirmedBooking||t.timeLocked)))throw Error('已有锁定或已确认的安排。请核对日期，解除锁定后再修改出发日。');
      plan.schedule={...plan.schedule,startDate:dates.start,dayCount:count,automaticIds:[],heldIdeaIds:[]};
      resizeDays(plan,count);
      if(changed)for(const d of plan.days)delete d.routeCard;
      if(changed)for(const item of plan.days.flatMap(d=>d.items)){
        invalidateService(item);
      }
      if(!trip){
        if((s.briefRevision??0)!==(note.studio?.briefRevision??0))throw Error('旅行条件已更新，请核对后再修改。');
        s.briefRevision=(s.briefRevision||0)+1;
      }
      s.dates=dates;
      if(!s.trip)s.inputOwner=tripOwner(s);
      if(s.trip)s.trip={...s.trip,...dates,when:period(dates.start,dates.days)};
    }
    plan.revision=version+1;
    current.projectTripPlan=plan;
    if(s.planning||(!s.activePlanId&&!s.localGuide))return;
    if(!canSync(current)){s.manual=true;return}
    saveLinked(current,s,current.title,manualBody(plan,planResult(s)));
  });
}
function rememberAdjustment(plan:TripPlan,s:Studio,day:number,id:string){
  const touched=plan.days.filter((d,i)=>i===day||d.items.some(t=>t.id===id));
  s.lastAdjustment={revision:plan.revision+1,turn:s.activePlanId,planning:s.planning,days:structuredClone(touched)};
}
// A drag names a favorite and a day, never arbitrary item or time data.
// Resolve both inside the same versioned write as a manual edit.
export function scheduleFavorite(note:KnowledgeNote,key:string,day:number){
  return setStudioPlan(note,(plan,s)=>{
    if((s.briefRevision??0)!==(note.studio?.briefRevision??0))throw Error('旅行条件已经改变，请重新选择日期。');
    const places=studioPlaces(s);
    const place=s.favorites.includes(key)&&places.find(p=>p.key===key);
    if(!place)throw Error('这个地点已不在想去清单里。');
    const target=plan.days[day];
    if(!Number.isInteger(day)||!target)throw Error('请选择行程中的一天。');
    const visits=plannedVisits(plan,key);
    if(visits.some(v=>v.day===day))throw Error('这一天已安排了'+place.name+'。');
    if(!visits.length&&relatedViewpoints(plan,places,place).some(v=>v.day===day))
      throw Error('当天已有这个景点的拍摄机位。如需再次前往，请打开地点详情，选择「另排一次」。');
    if(visits.length>1)throw Error('已安排多次，请在具体那一站调整日期。');
    const prior=visits[0]?.item;
    if(prior&&fixedReason(prior))throw Error('这项安排'+fixedReason(prior)+'，请先在原日期核对。');
    const item=prior??placeItem(place);
    const timing=item.reviewAddress?undefined:place.profile.timing;
    const date=travelDay(plan.schedule?.startDate,day);
    const minutes=item.visitTime?.minutes??suggestedStay(timing)??60;
    const arrival=routeArrival(plan,key,day);
    const accept=(start:string)=>{
      if(arrival?.day===day&&arrival.at&&start<arrival.at)return false;
      const review=reviewDay(plan,item,day,start,minutes,false);
      return !review.issues.length&&!review.shifts.length;
    };
    const start=initialVisitTime(target,item,minutes,timing,date,accept,places);
    if(!start)throw Error('当天没有合适的空档，请选择其他日期或手动调整时间。');
    rememberAdjustment(plan,s,day,item.id);
    scheduleEntry(plan,item,day,start,minutes);
  });
}
export function setStopNote(note:KnowledgeNote,id:string,text:string){
  return setStudioPlan(note,(plan,s)=>{
    const day=plan.days.findIndex(d=>d.items.some(t=>t.id===id));
    const item=plan.days[day]?.items.find(t=>t.id===id);
    if(!item)throw Error('这项安排已移除。');
    if(text.length>noteLimit)throw Error('请将备注控制在 '+noteLimit+' 字以内。');
    rememberAdjustment(plan,s,day,id);
    if(text.trim())item.travelerNote=text.trim();
    else delete item.travelerNote;
  });
}
export function scheduleItem(note:KnowledgeNote,item:TripItem,day:number,start:string,duration:number,dates?:{start:string;days:number},explicitFare=false,move?:{keepOrder:boolean;untimed?:boolean}&ShiftOptions,selection?:StudioPlace){
  return setStudioPlan(note,(plan,s)=>{
    const ride=item.journey;
    const prior=plan.days.flatMap(d=>d.items).find(t=>t.id===item.id);
    if(selection?.added){
      if(ride?.mode!=='visit'||ride.placeKey!==selection.key||ride.turn!==selection.turn||
        selection.point.label!==item.map?.from.label||(s.briefRevision??0)!==(note.studio?.briefRevision??0))
        throw Error('旅行或地点已变化，请重新选择地点。');
      keepPlace(s,selection);
    }
    if(ride?.mode==='visit'&&prior?.journey?.placeKey!==ride.placeKey&&(prior?.timeLocked||prior?.confirmedBooking))
      throw Error('请先核对预订或解除时间锁定。');
    if((item.travelerNote?.length??0)>noteLimit)throw Error('请将备注控制在 '+noteLimit+' 字以内。');
    const choosing=ride?.bookingOption!=null&&(ride.turn!==prior?.journey?.turn||ride.bookingOption!==prior.journey.bookingOption);
    let verified:TripItem['journey'];
    if(choosing){
      const turn=s.turns.find(t=>t.id===ride.turn);
      const proposal=turn&&rideOptions(s,plan,turn).find(v=>v.index===ride.bookingOption);
      if(!proposal||proposal.day!==day||proposal.old?.id!==prior?.id||proposal.leg[0]!==start||
        clockMinutes(proposal.leg[1])-clockMinutes(start)!==duration||proposal.leg[2]!==ride.mode||
        proposal.leg[4]!==ride.from||proposal.leg[5]!==ride.to)
        throw Error('方案、路段或时间已变化，请核对后重新选择。');
      verified=rideItem(proposal).journey;
    }
    if(!dates&&note.projectTripPlan&&move)rememberAdjustment(plan,s,day,item.id);
    if(move&&!move.untimed)rescheduleDay(plan,{...item,userEdited:true},day,start,duration,explicitFare,move.keepOrder,move);
    else {
      const refresh=plan.days.filter((d,i)=>i===day||d.items.some(row=>row.id===item.id)).map(captureVisitAdvice);
      if(move?.untimed)scheduleFlexibleStop(plan,{...item,userEdited:true},day);
      else scheduleEntry(plan,item,day,start,duration,explicitFare);
      refresh.forEach(update=>update());
    }
    if(verified){
      const saved=plan.days[day].items.find(t=>t.id===item.id);
      if(!saved?.journey||saved.visitTime?.start!==start||saved.visitTime.minutes!==duration)
        throw Error('实际时段与方案不符，请重新核对。');
      // Reflow clears the old time-bound evidence. Keep only the new
      // source and fare the traveller just reviewed.
      Object.assign(saved.journey,{bookingOption:verified.bookingOption,basis:verified.basis,backup:verified.backup,
        sources:verified.sources,...!explicitFare&&{fare:verified.fare}});
    }
  },dates);
}
export function acceptAlternative(note:KnowledgeNote,turnId:string,index:number){
  return setStudioPlan(note,(plan,studio)=>{
    const {target,day,binding}=previewAlternative({...note,studio,projectTripPlan:plan},turnId,index);
    if(binding!==previewAlternative(note,turnId,index).binding)throw Error('方案或地点已更新，请重新预览改动。');
    rememberAdjustment(plan,studio,day,'');
    plan.days[day]=target;
  });
}
export function undoScheduleEdit(note:KnowledgeNote,before:KnowledgeNote){
  const prior=before.projectTripPlan;
  if(!prior||note.id!==before.id||prior.revision+1!==note.projectTripPlan?.revision)throw Error('已保留最近一次修改，无法覆盖下一版行程。');
  if(before.studio?.manual&&linkedGuide(note)){
    // Undoing a legacy text reconciliation must bring back the exact manual
    // draft. It cannot roll back any subsequent typing or a new publication.
    if(note.revision!==before.revision+1||before.body!==note.studio?.beforeGuide?.body||!detachedTime(before))
      throw Error('正文已经更新，请从成稿记录核对旧稿。');
    return editStudio(note.id,(current,s)=>{
      checkVersion(current,note);
      current.projectTripPlan={...structuredClone(prior),revision:prior.revision+2};
      saveText(current,before.title,before.body);
      s.manual=true;
      s.localGuide=before.studio?.localGuide;
      s.generated=before.studio?.generated;
      s.beforeGuide=before.studio?.beforeGuide;
    });
  }
  return setStudioPlan(note,(plan,s)=>{
    if(s.activePlanId!==before.studio?.activePlanId)throw Error('当前建议已变化，请重新检查行程。');
    if(prior.schedule?.startDate!==plan.schedule?.startDate||prior.days.length!==plan.days.length){
      if((s.briefRevision??0)!==(before.studio?.briefRevision??0)+1)throw Error('旅行条件已经变化，请重新核对日期。');
      s.dates=before.studio?.dates;
      s.trip=before.studio?.trip;
      s.briefRevision=(s.briefRevision||0)+1;
    }
    for(const key of Object.keys(plan) as (keyof TripPlan)[])delete plan[key];
    Object.assign(plan,structuredClone(prior));
    for(const p of before.studio?.userPlaces??[]){
      if(!s.userPlaces?.some(q=>q.key===p.key)&&prior.days.some(d=>d.items.some(t=>t.journey?.placeKey===p.key)))keepPlace(s,p);
    }
  });
}

export function replaceRide(note:KnowledgeNote,id:string,day:number,dep:string,arr:string){
  return setStudioPlan(note,(plan,s)=>{
    const d=plan.days[day],item=d?.items.find(row=>row.id===id);
    const j=item?.journey;
    if(!item||!j||!note.studio)throw Error('找不到这段车程。');
    if(item.confirmedBooking||item.timeLocked)throw Error('请先核对预订或解除时间锁定，再切换班次。');
    const shown=checkedService(item,day,plan,planResult(note.studio))?.options.find(v=>v.dep===dep&&v.arr===arr);
    const check=checkedService(item,day,plan,planResult(s));
    const matches=check?.options.filter(v=>v.dep===dep&&v.arr===arr);
    const selected=matches?.length===1?matches[0]:undefined;
    if(!check||!selected||!shown||selected.url!==shown.url||selected.train!==shown.train||
        selected.fare!==shown.fare||selected.line!==shown.line)throw Error('班次或票价已更新，请重新核对。');
    if(check.selected?.dep===dep&&check.selected.arr===arr)throw Error('这班车已在行程中。');
    const warning=rideConflict(d,item,selected);
    if(warning)throw Error(warning);
    rememberAdjustment(plan,s,day,id);
    const update=captureVisitAdvice(d);
    item.visitTime={start:dep,minutes:clockMinutes(arr)-clockMinutes(dep)};
    j.end=arr;j.basis='reference';j.chosenService=true;delete j.personalFare;
    const name=selected.train||selected.line||'参考班次';
    j.fare=selected.fare?'JPY '+selected.fare.toLocaleString('en-US')+' / 人 · 单程 '+(selected.seat||''):'票价待查';
    const later=check.options.find(x=>x.dep>dep);
    j.backup=later?'后续参考 '+later.dep+'–'+later.arr+(rideConflict(d,item,later)?'，后续安排需调整':''):'后续班次待查';
    j.sources=[['ride','班次原页',selected.url]];
    if(selected.tariff&&selected.tariff!==selected.url)j.sources.push(['cost','票价来源',selected.tariff]);
    if(!j.customTitle)item.title=name+' · '+j.from+' → '+j.to;
    if(!j.customDetail)item.body=[name,selected.platform&&'出发站台 '+selected.platform,selected.out&&'到达站台 '+selected.out,
      '按出行日查到的参考，临行前核对运行公告。'].filter(Boolean).join(' · ');
    if(item.map?.legs?.length===1){
      const leg=item.map.legs[0];
      leg.label=item.title;
      // Different operators can serve the same two stations via different routes.
      if(leg.railway&&selected.line&&!selected.line.includes(leg.railway.line))delete leg.railway;
    }
    delete d.routeCard;
    update();
  });
}
export function confirmBooking(note:KnowledgeNote,id:string,confirmed:boolean){
  return setStudioPlan(note,(plan,studio)=>{
    const day=plan.days.findIndex(d=>d.items.some(t=>t.id===id));
    const item=plan.days[day]?.items.find(t=>t.id===id);
    if(!item)throw Error('这项安排已更改，请查看最新日程。');
    if(confirmed){
      const row=bookingRow(item,day,currentVenues(plan,studioPlaces(studio),studio.favorites));
      if(!row||row.needsChoice)throw Error('请先选定具体的预订项目。');
    }
    if(confirmed)item.confirmedBooking=true;else delete item.confirmedBooking;
  });
}
export function removeItem(note:KnowledgeNote,id:string){
  return setStudioPlan(note,(plan,s)=>{
    const day=plan.days.find(d=>d.items.some(t=>t.id===id));
    if(!day)throw Error('该项目已移出行程。');
    if(day.items.some(t=>t.id===id&&(t.confirmedBooking||t.timeLocked)))throw Error('请先核对预订或解除时间锁定，再从行程移除。');
    rememberAdjustment(plan,s,plan.days.indexOf(day),id);
    const refresh=captureVisitAdvice(day);
    day.items=day.items.filter(t=>t.id!==id);
    refresh();
    delete day.routeCard;
  });
}

// A provider may return a photo page or a hotlink that is not an image.
// As in the project photo picker, keep only decoded, full-size display links.
// Binary data, signed URLs and temporary map references never enter the note.
export async function verifyStudioPictures(result:StudioResult,stopped:()=>boolean,probe=decodePhoto) {
  const jobs=result.shape.profiles.flatMap(profile=>{
    const urls=new Set(profile.photos.map(p=>p.url));
    const tasks=(profile.candidates??[]).filter(c=>{
      if(!publicImageLink(c.url)||!publicImageLink(c.page)||urls.has(c.url))return false;
      urls.add(c.url);return true;
    }).map(c=>({profile,c}));
    delete profile.candidates;
    return tasks;
  });
  const flags=await probeStudioLinks(jobs.map(({c})=>[c.url,c.page]),stopped,probe);
  if(!stopped())jobs.forEach(({profile,c},i)=>{
    if(flags[i]&&profile.photos.length<8)profile.photos.push(c);
  });
}
export async function probeStudioLinks(links:[string,string][],stopped:()=>boolean,probe=decodePhoto) {
  const flags=Array<boolean|null>(links.length).fill(null);
  const end=Date.now()+25000;
  let index=0;
  async function next(){
    while(index<links.length&&!stopped()&&Date.now()<end){
      const i=index++;
      const [src,page]=links[i];
      const url=publicImageLink(src);
      if(!url||!publicImageLink(page)||src===page){flags[i]=false;continue}
      try{flags[i]=await probe(url)}catch{flags[i]=false}
    }
  }
  await Promise.all(Array.from({length:Math.min(links.length,8)},next));
  return flags;
}
function decodePhoto(url:string):Promise<boolean> {
  return new Promise(resolve=>{
    const image=new Image();
    const timer=setTimeout(()=>finish(false),7800);
    function finish(ok:boolean){
      clearTimeout(timer);image.onerror=null;image.onload=null;
      if(!ok)image.removeAttribute('src');
      resolve(ok);
    }
    image.referrerPolicy='no-referrer';
    image.onload=()=>finish(image.naturalWidth>=200&&image.naturalHeight>=120&&image.naturalWidth*image.naturalHeight<=48000000);
    image.onerror=()=>finish(false);
    image.src=url;
  });
}

const pendingAlbums=new Map<string,Promise<TravelPhotoRef|undefined>>();
// Chat and Ideas can decode the same link in one frame. Only the matching
// local receipt can promote it. A late image cannot recreate a deleted turn.
export function rememberDialogueCover(noteId:string,place:StudioPlace,photo:TravelPhotoRef){
  if(!publicCover(photo)||place.profile.photos.some(p=>p.url===photo.url))return;
  const id=place.profile.id,key=JSON.stringify([noteId,place.turn,id,'display',photo.url]);
  if(pendingAlbums.has(key))return;
  const task=mutateStudio(noteId,lib=>{
    const s=lib.notes.find(n=>n.id===noteId&&!n.archivedAt)?.studio;
    const turn=s?.turns.find(t=>t.id===place.turn);
    const result=turn?.result??turn?.candidates;
    if(!s||!turn?.dialogue||turn.stopped||turn.dismissed||turn.error||!sameTripRequest(s,turn)||
      result?.noteId!==noteId||result.requestId!==turn.id)return;
    const row=result.shape.places.find(r=>r[0]===id);
    if(!row||row[1]!==place.name||(row[2]||result.shape.area)!==place.region||(row[6]||row[1])!==place.local)return;
    const profile=result.shape.profiles.find(p=>p.id===id);
    const link=profile?.photoLinks?.find(p=>p.url===photo.url&&p.page===photo.page);
    if(link)appendIdeaPhotos(result,id,[link],true);
  },true).then(()=>undefined,()=>undefined).finally(()=>pendingAlbums.delete(key));
  pendingAlbums.set(key,task);
}
export function openIdeaAlbum(noteId:string,place:StudioPlace,coverSignal?:AbortSignal){
  const host=desktopHost();
  const coverOnly=!!coverSignal;
  if(coverSignal?.aborted||place.added&&!place.added.lookup)return;
  if(!host?.loadIdeaAlbum||!coverOnly&&(place.profile.albumLoaded||place.profile.photos.length>=8))return;
  const turnId=place.turn,placeId=place.profile.id;
  const key=JSON.stringify([noteId,turnId,placeId,place.key,place.profile.address,coverOnly]);
  const prior=pendingAlbums.get(key);
  if(prior)return prior;
  const requestId=crypto.randomUUID();
  const cancel=()=>{
    pendingAlbums.delete(key);
    void host.stopAssistant?.(requestId).catch(()=>{});
  };
  coverSignal?.addEventListener('abort',cancel,{once:true});
  const task=host.loadIdeaAlbum({requestId,noteId,turnId,placeId,...coverOnly&&{coverOnly}},links=>probeStudioLinks(links,()=>!!coverSignal?.aborted))
    .then(async reply=>{
      if(coverSignal?.aborted||reply.requestId!==requestId||reply.noteId!==noteId||reply.turnId!==turnId||reply.placeId!==placeId||!reply.photos.length)return;
      if(reply.previewOnly){
        const photo=reply.photos[0];
        return coverOnly&&publicCover(photo)?photo:undefined;
      }
      const merge=(studio:Studio)=>{
        if(place.added){
          const p=studio.userPlaces?.find(v=>v.key===place.key&&v.turn===turnId&&v.profile.id===placeId);
          if(!p?.added?.lookup||p.added.hidden||p.name!==place.name||p.region!==place.region||
             p.profile.address!==place.profile.address||p.point.placeId!==place.point.placeId||coverSignal?.aborted)return;
          if(coverOnly&&p.profile.photos.length)return;
          appendPlacePhotos(p.profile,studio.userPlaces!.map(v=>v.profile),reply.photos,coverOnly);
          return;
        }
        const turn=studio.turns.find(t=>t.id===turnId);
        const result=turn?.result??turn?.candidates;
        const row=result?.shape.places.find(r=>r[0]===placeId);
        if(!result||result.noteId!==noteId||result.requestId!==turnId||!row||row[1]!==place.name||
           (row[2]||result.shape.area)!==place.region||(row[6]||row[1])!==place.local)throw Error('地点已更改或移除。');
        if(coverOnly){
          const profile=result.shape.profiles.find(p=>p.id===placeId);
          if(coverSignal?.aborted||turn?.stopped||turn?.dismissed||!profile||
             profile.address&&place.profile.address&&profile.address!==place.profile.address||
             profile.photos.some(p=>!place.profile.photos.some(q=>q.url===p.url)))return;
        }
        appendIdeaPhotos(result,placeId,reply.photos,coverOnly);
      };
      if(coverOnly){
        // A background cover must not change note order or trigger a plan edit.
        await mutateStudio(noteId,lib=>{
          const studio=lib.notes.find(n=>n.id===noteId&&!n.archivedAt)?.studio;
          if(studio)merge(studio);
        },true);
      }else await editStudio(noteId,(_,studio)=>merge(studio),true);
    }).finally(()=>{
      coverSignal?.removeEventListener('abort',cancel);
      if(pendingAlbums.get(key)===task)pendingAlbums.delete(key);
    });
  pendingAlbums.set(key,task);
  return task;
}

// Requests live outside React so switching tabs, opening another note and Activity
// remounts can never submit a second run or deliver to the selected note by mistake.
export interface StudioSubmission {
  agentAutomatic?:true;
  page?:StudioTurn['page'];
  calendar?:{binding:ScheduleBinding;projects:import('./types').Snapshot[]};
  agentConnectionId?:string;
  continuation?:StudioTurn['continuation'];
  photoBrief?:PhotoPurpose;
  replyTo?:StudioTurn['replyTo'];
  impact?:Omit<NonNullable<StudioTurn['impact']>,'revision'>&{context:string};
  paste?:NotePaste;
  media?:TurnMedia;
  original?:{id:string;excerpt:string};
  explicitDirect?:boolean;
  operation?:TripOperation;
  updateView?:StudioTurn['updateView'];
  direct?:boolean;
  expandIdeas?:boolean;
  resumePlan?:string;
  suggestProject?:(note:KnowledgeNote,turn:StudioTurn,result:StudioResult,lookup?:string)=>Promise<StudioTurn['projectProposal']>;
  workspace?:import('../state/assistantThread').WorkspaceRequest;
  interpret?:StudioIntent; reuse?:boolean;
  bookingFor?:StudioTurn['bookingFor'];
  prepareWork?:(action:WorkAction,channel:ChatChannel|undefined,reuse:boolean)=>WorkInput;
  channel?:ChatChannel; reference?:NoteReference; onSaved?:()=>void;
  sources?:(noteId:string)=>Promise<import('./travelStudio').StudioRequest['workspace']>;
}
// Only a complete, still-current plan can release the author's second clause.
// Read this twice, including inside the compare-and-swap that creates its turn.
function nextFlight(note:KnowledgeNote,parent:string){
  const s=note.studio,t=s?.turns.at(-1),r=t?.result;
  if(!s||s.kind!=='travel'||!t||t.id!==parent||t.mode!=='plan'||t.error||t.stopped||t.dismissed||t.filledDays||
     t.reference||t.work||t.workspace||t.direct||t.planSection||!sameTripRequest(s,t)||!r?.planning||r.unstructured||
     r.requestId!==parent||r.noteId!==note.id||r.revision!==note.revision||r.planning.total!==r.shape.days.length||
     !r.shape.days.length||r.shape.days.some(day=>!day.events.length)||r.review?.left.some(item=>item.level>=40)||
     (note.projectTripPlan?.revision??0)!==(t.applied?t.planRevision:t.basedOnPlan)||
     JSON.stringify(t.selectedKeys)!==JSON.stringify(s.favorites))return;
  return afterPlanFlight(t.question);
}

export async function submitStudio(note:KnowledgeNote,mode:StudioMode,question:string,pictures?:string[],work?:WorkInput,submission?:StudioSubmission):Promise<void>{
  return runStudioTurn(note,mode,question,pictures,work,submission);
}

async function runStudioTurn(note:KnowledgeNote,mode:StudioMode,question:string,pictures?:string[],work?:WorkInput,submission?:StudioSubmission,afterPlan?:string):Promise<void>{
  const impact=submission?.impact;
  if(impact&&(mode!=='note'||note.studio?.kind!=='note'||work||pictures||!impact.stamp||!impact.context||
      Object.keys(submission).some(key=>key!=='impact')))throw Error('请从当前笔记重新检查修改影响。');
  const original=submission?.original;
  const reference=submission?.reference;
  const {paste,media}=submission??{};
  const photoBrief=media?.photoBrief??submission?.photoBrief;
  if(photoBrief&&(!(paste||media)||submission?.direct||note.studio?.kind!=='note'||
      submission?.channel!==(photoBrief==='notes'?undefined:photoBrief)||work&&work.selection.action!=='talk'))
    throw Error('请在工作笔记中选择照片和整理方式。');
  if(paste||media){
    if(paste&&media||mode!=='note'||pictures||submission?.workspace||submission?.sources||
       submission?.interpret||original||submission?.resumePlan)throw Error('请在本轮对话中发送图片或链接。');
    if(isLocalOnly(question)||hasSecret(question))throw Error('这条消息仅适合本机保存，请检查内容。');
    const images=paste?.images??chatFiles(note,media?.imageIds??[]);
    if(photoBrief)checkPhotoSet(images);else checkChatImages(images);
  }
  if(original&&(mode!=='ideas'||note.studio?.kind!=='travel'||reference||work||submission?.direct||submission?.interpret||
      submission?.operation||submission?.workspace||submission?.sources||submission?.expandIdeas||submission?.bookingFor||submission?.channel||
      !note.studio.collected?.some(c=>c.id===original.id&&!c.archived)))throw Error('请在原旅行的素材收集站中重新选择。');
  const resume=submission?.resumePlan;
  const id=note.id,requestId=resume??crypto.randomUUID(),host=desktopHost();
  const direct=submission?.direct===true;
  const calendar=!direct&&!work&&!impact&&!submission?.workspace&&!original&&
    (mode==='note'||mode==='write'||submission?.interpret?.scope==='note')?submission?.calendar:undefined;
  const binding=calendar?.binding;
  const forContext=(source:KnowledgeNote)=>binding&&source.studio?
    {...source,studio:scheduleConversation(source.studio,binding)}:source;
  const clock=studioClock();
  let operation=submission?.operation;
  if(operation&&(direct||mode!=='consult'||note.studio?.kind!=='travel'||work||reference||pictures||
    submission?.workspace||submission?.sources||submission?.interpret||submission?.channel||resume||
    submission?.bookingFor&&!(submission.bookingFor.category==='transport'&&operation.kind==='transport')))
    throw Error('请在原来的旅行对话中选择操作。');
  if(direct&&(mode!=='note'||resume||work||pictures||reference||submission.channel||submission.workspace||submission.interpret||submission.sources||
    submission.bookingFor||submission.expandIdeas||submission.suggestProject||submission.prepareWork||submission.reuse!==undefined))
    throw Error('直接对话只发送本轮文字，请移除附加操作。');
  const user=direct?question:question.trim();
  if(isLocalOnly(user)&&!submission?.workspace?.scope.localOnly)throw Error('这条消息要求仅在本机处理，已停止发送。');
  if(direct&&hasSecret(user))throw Error('内容可能包含凭据，请先移除后再发送。');
  if(!user.trim()||user.length>6000)throw Error('请输入 1 至 6000 字。');
  if(studioJob(id))throw Error('这篇笔记还有一条回复正在生成。');
  if(resume&&(mode!=='plan'||work||reference||pictures||submission?.workspace||submission?.interpret||
    studioJobs(id)?.some(j=>j.id===resume)||!resumablePlan(note,resume)))throw Error('请从当前行程继续排。');
  if(reference)checkReference(note,reference);
  const hint=!reference&&!pictures&&!submission?.workspace&&!submission?.sources?submission?.interpret:undefined;
  const interpret:StudioIntent|undefined=work?
    hint&&submission?.prepareWork&&(editionChannel(work.selection.action)||['talk','draft','research'].includes(work.selection.action))?
      {...hint,scope:'work'}:undefined:hint&&{scope:hint.scope,previous:hint.previous,
        ...hint.scope==='note'&&hint.clarification&&{clarification:hint.clarification},
        ...note.studio?.kind==='travel'&&note.projectTripPlan?.days.length&&['trip','travel'].includes(hint.scope)&&{itinerary:true}};
  if(interpret)mode=interpret.scope==='work'?'note':'ideas';
  const writing=mode==='note'||mode==='write';
  const channel=writing?(editionChannel(work?.selection.action)??submission?.channel??(work?.selection.action==='research'?'research':
    work&&!work.selection.noteAction&&['draft','talk','table'].includes(work.selection.action)?requestedChannel(user):undefined)):undefined;
  let profile=photoBrief?submission?.channel:interpret||channel==='travel'?undefined:channel;
  const context=reference?referenceContext(work?.context??studioContext(forContext(inStudio(note)),mode,profile,user),reference,work?.requiredContextChars):undefined;
  let tickets=mode==='flights'?studioFlightInput(inStudio(note),user,requestId,new Date(),afterPlan):undefined;
  let completed:KnowledgeNote|undefined;
  const publish=(job?:Job)=>announce(id,requestId,job);
  const ownJob=()=>studioJobs(id)?.find(j=>j.id===requestId);
  const query=submission?.workspace;
  const dialogue=(mode==='ideas'||mode==='consult')&&!interpret&&!query&&!reference&&!work&&!operation&&
    !pictures&&!original&&!media&&!submission?.bookingFor&&!submission?.sources&&
    (note.studio?.kind==='travel'||!note.studio?.format||note.studio.format==='灵感笔记');
  // Retrying the original lookup has exactly the same lifetime as sending it.
  const discovery=dialogue&&mode==='ideas'&&!submission?.expandIdeas&&!submission?.updateView&&
    readDiscovery(id)?.studio?.seed===user;
  const editTurn=(edit:StudioEdit)=>editStudio(id,edit,discovery);
  const replyTo=submission?.replyTo;
  if(replyTo&&(!dialogue||mode!=='consult'||hasSecret(user)||isLocalOnly(user)))
    throw Error('请检查回答，移除可能的凭据或仅限本机的文字。');
  const controller=query?new AbortController():undefined;
  if(note.studio?.kind==='note'||note.studio?.kind==='travel'&&submission?.updateView)rememberTurn(id,requestId);
  publish({id:requestId,progress:{stage:'searching'},controller});
  const authored=questionCaption(user,media??(paste?{links:paste.links}:undefined));
  // A retry of “change slide 2” still belongs to the same outline. Only the
  // exact failed turn may supply its plan. Admission rechecks the saved turn.
  const link=submission?.continuation;
  const failed=link&&failedNoteTurn(note.studio,link.text);
  const resumedPlan=failed&&failed.id===link?.turnId&&failed.question===user?failed.methodPlan:undefined;
  const fields=(resolved=false)=>({mode,
    methodPlan:direct||query||impact||original||reference||operation||work?.selection.noteAction||interpret&&!resolved?undefined:
      (work?.selection.research?undefined:resumedPlan)??studioMethodPlan(note.studio,authored,{mode,channel:profile,action:work?.selection.action,studyPhase:work?.selection.research?.phase,lens:work?.selection.lens,photos:!!photoBrief,resolved}),
    ...dialogue&&{dialogue:true},channel:profile,work:work?.selection,flight:tickets?.flight,...operation&&{operation},
    ...note.studio?.kind==='travel'&&{tripOwner:tripOwner(note.studio),tripDestination:note.studio.trip?.destination},
    ...mode==='ideas'&&submission?.expandIdeas&&!reference&&!work&&!query&&{expansion:true},
    ...mode==='plan'&&{selectedKeys:[...note.studio?.favorites??[]],
      fillItinerary:!reference&&!work&&!query&&itineraryAction(user,note.studio?.kind==='travel')==='fill'},
    ...submission?.bookingFor&&{bookingFor:submission.bookingFor},
    basedOnPlan:mode==='plan'||mode==='ideas'||submission?.bookingFor||operation?note.projectTripPlan?.revision??0:undefined,
    basedOnBrief:['plan','ideas','flights','consult'].includes(mode)||submission?.updateView?note.studio?.briefRevision||0:undefined});
  const agentConnectionId=submission?.agentConnectionId;
  const initial:StudioTurn={id:requestId,...submission?.agentAutomatic&&!agentConnectionId&&{agentAutomatic:true},...submission?.page&&{page:submission.page},...agentConnectionId&&{agentConnectionId},...submission?.continuation&&{continuation:submission.continuation},...replyTo&&{replyTo},...impact&&{impact:{revision:note.revision,stamp:impact.stamp,from:impact.from,through:impact.through},memoryOmitted:true},...original&&{originalId:original.id},...direct&&{direct:true},
    ...note.studio?.kind==='travel'&&submission?.updateView&&{updateView:submission.updateView},
    ...binding&&{scheduleStamp:binding.stamp},
    ...(binding||note.studio?.kind==='note')&&{memoryScope:scopeKey(binding?.scope??note.studio?.work?.owner),
      ...direct&&(submission?.explicitDirect||note.studio?.work?.owner)&&{memoryOmitted:true}},question:query&&hasSecret(user)?'已隐藏可能包含凭据的消息':user,...query&&{workspace:query.scope},
    at:now(),imageCount:pictures?.length,reference,interpret,reuse:submission?.reuse,resolved:submission?.reuse!==undefined||undefined,...fields()};
  const checkWork=(s:Studio)=>{
    if(impact&&(s.kind!=='note'||JSON.stringify(s.work?.refs)!==JSON.stringify(note.studio?.work?.refs)))
      throw Error('参考资料已有变化，请重新检查。');
    if(original&&!s.collected?.some(c=>c.id===original.id&&!c.archived))throw Error('素材已移除，请重新选择。');
    if(s.kind==='note'&&scopeKey(s.work?.owner)!==scopeKey(note.studio?.work?.owner))
      throw Error('所属项目已有变化，请重新发送。');
    if(work&&(!s.work||JSON.stringify(s.work.owner)!==JSON.stringify(work.scope)||JSON.stringify(s.work.refs.map(r=>r.key))!==JSON.stringify(work.selection.refs)))throw Error('项目或参考资料已经改变，请核对后重新发送。');
  };
  const setKind=(s:Studio)=>{
    if(!work&&['ideas','consult','explore','plan','pictures','flights'].includes(mode)&&
      (!s.format||s.format==='灵感笔记'||mode==='plan'))s.kind='travel';
  };
  const stopped=()=>{const job=ownJob();return !job||!!job.cancelled};
  let active=false;
  let progressSaved=Promise.resolve();
  const off=host&&watchNoteProgress(host,requestId,e=>{
    const job=ownJob();
    if(!job||e.noteId!==id||!e.studio||job.cancelled)return;
    clock.observe(e.studio);
    if(e.studio.sent){
      const {id:source,text,images}=e.studio.sent;
      if(!discovery&&typeof text==='string'&&text.length<=200000){
        sentTexts.set(sentKey(id,requestId,source),{note:id,turn:requestId,source,text,images});
        if(sentTexts.size>32)sentTexts.delete(sentTexts.keys().next().value!);
      }
      if(note.studio?.kind==='note'||dialogue)publish({...job,progress:{...job.progress,provider:e.studio.provider??job.progress.provider,
        source:e.studio.source??job.progress.source??'accepted'}});
      return;
    }
    const {photoCheckpoint,...update}=e.studio;
    if(photoBrief&&photoCheckpoint){
      progressSaved=progressSaved.then(async()=>{
        await editTurn((current,s)=>{
          const turn=s.turns.find(t=>t.id===requestId);
          if(!turn||turn.result||turn.dismissed||turn.error||turn.memoryScope!==initial.memoryScope)return;
          const pages=checkedPhotoCheckpoint(turn,photoCheckpoint);
          if(pages&&pages.length>(turn.photoCheckpoint?.length??0)&&pages.every(p=>current.attachments.some(f=>f.id===p.fileId)))
            turn.photoCheckpoint=pages;
        });
      }).catch(()=>{ /* final receipt is checked independently below */ });
    }
    publish({...job,progress:{...job.progress,...update}});
    // Overlap the next empty connection with the rest of this batch. This
    // doesn't reserve a job, start a turn, or block More on photos or sources.
    if(!dialogue&&mode==='ideas'&&!job.progress.ideas?.length&&e.studio.ideas?.length)prepareTravelIdeas();
    if(e.studio.planning&&e.studio.draftDays?.length&&!job.progress.draftDays?.length&&
       e.studio.draftDays.length<e.studio.planning.total)prepareTravelIdeas();
    const partial=placePreview(e.studio,initial,id,note.revision);
    if(partial)progressSaved=progressSaved.then(async()=>{
      if(stopped())return;
      const saved=await editTurn((current,s,library)=>{
        const turn=s.turns.find(v=>v.id===requestId);
        if(turn&&!turn.error&&!turn.result&&!stopped()&&sameTripRequest(s,turn)){
          if(partial.catalog?.outline){
            if(s.turns.at(-1)===turn&&!current.projectTripPlan?.days.some(d=>d.items.length))turn.outline=partial;
            return;
          }
          if(turn.interpret&&partial.mode==='ideas'&&partial.shape.places.length)setKind(s);
          turn.candidates=withOpenedAlbums(checkedDraft(turn,partial),turn.candidates);
          fillEmptyItinerary(current,s,turn,note,library);
        }
      });
      const current=ownJob();
      if(current&&!current.background&&!current.cancelled&&saved.studio?.kind==='travel'&&
         canFinishInBackground(saved.studio.turns.find(t=>t.id===requestId)))publish({...current,background:true});
    }).catch(()=>{ /* the final receipt is still saved and validated below */ });
  });
  try{
    let saved=await withPastedImages(paste?.images??[],files=>editTurn((current,s,library)=>{
      if(afterPlan&&(nextFlight(current,afterPlan)!==user||current.projectTripPlan?.revision!==note.projectTripPlan?.revision))return;
      if(current.revision!==note.revision)throw Error('正文已更新，请从最新版本继续。');
      if(!sameTripRequest(s,initial))throw Error('旅行条件或归属已变化，请重新发送。');
      if((initial.bookingFor||initial.operation||interpret?.itinerary)&&(current.projectTripPlan?.revision??0)!==initial.basedOnPlan)throw Error('行程已更新，请重新选择时段。');
      if(reference)checkReference(current,reference);
      if(replyTo){
        const previous=s.turns.at(-1),form=publicFollowUp(previous?.result?.followUp);
        if(!previous?.dialogue||previous.id!==replyTo.turnId||previous.skippedFollowUp||
          !sameTripRequest(s,previous)||!form||form.id!==replyTo.formId||!replyTo.indices.length||
          replyTo.indices.some(i=>!Number.isInteger(i)||!form.questions[i]))
          throw Error('这组问题已经变化，请回到最新对话。');
      }
      checkWork(s);
      if(calendar)checkScheduleBinding(current,calendar.projects,initial);
      if(initial.page)notePageContext(current,initial);
      if(work)checkResearchStep(current,work.selection);
      if(!interpret)setKind(s);
      if(mode==='ideas'){
        initial.basedOnPlan=current.projectTripPlan?.revision??0;
        initial.recommendationDays=recommendationDays(current.projectTripPlan);
      }
      if(mode==='plan'){
        if(resume){
          const prior=s.turns.at(-1);
          if(!prior||prior.question!==user||!resumablePlan(current,resume))throw Error('行程已变化，请核对后再排。');
          prior.agentConnectionId=agentConnectionId;
          prior.agentAutomatic=initial.agentAutomatic;
          delete prior.stopped;
          delete prior.error;
          // The interrupted attempt's offsets exclude this resumed segment.
          delete prior.timing;
          return;
        }
        initial.selectedKeys=[...s.favorites];
        initial.basedOnPlan=current.projectTripPlan?.revision??0;
        if(applyLastDraft(current,s,initial,note,library))return;
        bindPlanScope(current,initial);
      }
      if(paste||media){
        if(stopped())throw Error('已停止。');
        if(media?.imageIds)chatFiles(current,media.imageIds);
        initial.media=media??turnMedia(paste!.links,files);
        if(initial.media&&photoBrief)initial.media={...initial.media,photoBrief};
        current.attachments.push(...files);
      }
      // Persist the author's request before asking any provider. Later reads
      // still check the current owner, privacy, cancellation and source kind.
      if(!query&&!reference&&!impact&&!operation&&!original&&!media&&!paste&&!pictures&&
         !initial.memoryOmitted&&!submission?.explicitDirect&&!submission?.bookingFor&&!submission?.expandIdeas&&
         !hasSecret(user)&&!isLocalOnly(user))initial.memoryInput=true;
      s.turns.push({...initial});
      checkNoteContinuation(scheduleConversation(s,binding),initial);
    }));
    active=true;
    submission?.onSaved?.();
    if(afterPlan&&saved.studio?.turns.at(-1)?.id!==requestId)return;
    if(saved.studio?.turns.some(t=>t.id===requestId&&t.acceptedDraftId))return;
    if(query&&controller){
      const {text,reply}=await query({id:requestId,signal:controller.signal});
      controller.signal.throwIfAborted();
      await editTurn((current,s)=>{
        const turn=s.turns.find(t=>t.id===requestId);
        if(!turn||turn.result||stopped())throw Error('本次整理已停止。');
        // Let the standard editor preview usable writing. A setting, command
        // acknowledgement or missing record must not propose a paragraph.
        if(reply.methodPlan)turn.methodPlan=reply.methodPlan;
        if(reply.query&&reply.citations.length&&!reply.requested&&!discussionStage(reply.methodPlan?.stage))turn.workspaceContent=true;
        turn.result={mode,requestId,noteId:id,revision:saved.revision,at:now(),raw:text,
          sourceIds:reply.citations.map(c=>c.id),
          stats:reply.provider&&reply.providerRequestId?[{provider:reply.provider,requestId:reply.providerRequestId,model:'',conversation:'',policy:''}]:[],
          shape:{answer:text,document:'',title:'',area:'',assumptions:[],check:[],sources:[],profiles:[],places:[],
            start:'',days:[],legs:[],flights:[],tables:[]}};
        if(turn.work)delete turn.work.base;
        if(reply.query&&!reply.requested&&!reply.issue)applySlideAnswer(current,saved,turn);
      });
      return;
    }
    if(stopped())throw Error('已停止');
    const compose=host?.composeStudio;
    const run=async(input:Pick<StudioRequest,'recognizeOriginal'|'operation'|'expandIdeas'|'interpret'|'context'|'channel'|'pictures'|'work'|'workspace'|'flight'|'previousFlightId'|'planBrief'>)=>{
      if(!compose)throw Error('请在新版 QuanDeck 桌面端连接 Agent 后重试。');
      if(stopped())throw Error('已停止');
      const reply=await compose({mode,...agentConnectionId&&{agentConnectionId},question:user,noteId:id,revision:saved.revision,requestId,...discovery&&{discovery:true},...direct&&{direct:true},...initial.dialogue&&{dialogue:true},
        ...initial.media?.imageIds&&{imageIds:initial.media.imageIds},...photoBrief&&{photoBrief},...input},links=>probeStudioLinks(links,stopped));
      if(stopped())throw Error('已停止');
      if(reply.noteId!==id||reply.revision!==saved.revision||reply.requestId!==requestId||
        !reply.sourceIds.includes(id+'@'+saved.revision)||'mode' in reply&&reply.mode!==mode)throw Error('回复没有匹配到这篇笔记，请重试。');
      return reply;
    };
    const execute=async(raw?:string)=>{
      if(operation?.kind==='adjust')return changeReceipt(saved,initial,[],raw);
      const workspace=tickets?undefined:await submission?.sources?.(id);
      const source=original&&saved.studio?.collected?.find(c=>c.id===original.id&&!c.archived);
      if(original&&!source)throw Error('素材已移除，请重新选择。');
      const background=source&&original?{recognizeOriginal:true,context:recognitionContext(source,original.excerpt,!!pictures?.length)}:direct?{}:operation?{operation,context:tripOperationContext(saved,initial)}:
        tickets??{context:initial.page?notePageContext(saved,initial):impact?.context??context??work?.context??studioContext(forContext(saved),mode,profile,user,initial.reuse)};
      const reply=await run({channel:profile,...workspace&&{workspace},...background,
        ...initial.expansion&&saved.studio&&{expandIdeas:{
          seen:studioPlaces(saved.studio).slice(0,240).map(p=>[p.name,p.region,p.local] as [string,string,string])}},
        ...mode==='plan'&&!work&&{planBrief:itineraryBrief(saved,context,resume,requestId)},pictures,
        work:work&&{action:work.selection.action,...work.selection.research&&{studyPhase:work.selection.research.phase},...work.selection.noteAction&&{noteAction:work.selection.noteAction},
          ...work.selection.action==='talk'&&(work.selection.guided||work.selection.feedback)&&{adviceOnly:true}}});
      if('route' in reply)throw Error('本次回复没有完成，请重试。');
      return reply;
    };
    let result:StudioResult,lookup:string|undefined;
    if(interpret){
      const reply=await run({interpret,context:interpret.scope==='trip'||interpret.scope==='travel'?
        operationContext(saved,initial)??studioContext(saved,'ideas',undefined,user):undefined});
      if('route' in reply){
        const route=decidedRoute(reply,interpret);
        lookup=reply.lookup;
        const transfer=!!work&&route.channel==='travel';
        // An explicit reference made by the user takes precedence over an
        // omitted optional model field. The normal source checks still apply.
        const reuse=reply.reuse||mentionsLastAnswer(user);
        if(work&&!transfer){
          const action=route.mode==='write'?channelEdition(route.channel)??'draft':'talk';
          work=submission!.prepareWork!(action,route.channel,reuse);
        }
        mode=work?'note':route.mode;
        if(reply.operation&&(mode!=='consult'||work||!['travel','trip'].includes(interpret.scope)||
          reply.operation.kind==='option'||reply.operation.kind==='adjust'&&!interpret.itinerary))
          throw Error('本轮旅行操作与当前行程不匹配。');
        if(mode==='consult'&&interpret.itinerary&&!work){
          // Older providers can still return only the presentation channel.
          // Keep a single existing-plan adjustment on the bounded contract.
          operation=reply.operation??(singleStopRequest(user)&&!/班次|时刻表|车次|营业|票价|实景|照片|来源|网上|官网/u.test(user)?
            {kind:'review'}:undefined);
        }
        profile=route.channel==='travel'?undefined:route.channel;
        tickets=mode==='flights'?studioFlightInput(saved,user,requestId):undefined;
        Object.assign(initial,fields(true),{resolved:true,reuse,interpret:undefined});
        await progressSaved;
        saved=await editTurn((current,s)=>{
          const turn=s.turns.find(t=>t.id===requestId);
          if(!turn||turn.result||turn.candidates||stopped())throw Error('本次整理已停止。');
          if(current.revision!==saved.revision||s.briefRevision!==saved.studio?.briefRevision||
            current.projectTripPlan?.revision!==saved.projectTripPlan?.revision)throw Error('笔记或行程已更新，请从最新版本继续。');
          checkWork(s);
          if(calendar)checkScheduleBinding(current,calendar.projects,initial);
          if(work)checkResearchStep(current,work.selection);
          if(!sameTripRequest(s,initial))throw Error('旅行条件或归属已变化，请重新发送。');
          if(transfer){
            // The editor may not be mounted yet, or the user may have switched notes.
            s.work!.travelQuestion=user;
            s.turns.splice(s.turns.indexOf(turn),1);
            return;
          }
          if(!work&&!s.format&&s.turns.length===1&&!s.fromExisting&&s.kind==='note'&&route.format)s.format=route.format;
          setKind(s);
          if(mode==='plan')bindPlanScope(current,initial);
          Object.assign(turn,initial);
        });
        if(stopped())throw Error('已停止');
        if(transfer)return;
        publish({id:requestId,progress:{stage:'searching'}});
        result=await execute(reply.raw);
        result.stats=[...reply.stats,...result.stats];
      }else{
        result=reply;
        if(!reply.shape.places.length&&mode==='ideas')mode=result.mode='note';
      }
    }else result=await execute();
    if(direct&&'savedDirect' in result&&result.savedDirect===true)return;
    // Include routing, waiting, any user authorization and provider retries.
    // Capture before saving the answer so an unrelated storage delay stays separate.
    const timing=clock.finish();
    if(result.work?.notePoints){
      const checked=work?.selection.noteAction?verifiedPoints(result.work.notePoints,work.paper,work.excerpt||'',work.selection.quote):[];
      if(checked.length)result.work.notePoints=checked;
      else delete result.work.notePoints;
    }
    if(!initial.dialogue)await verifyStudioPictures(result,stopped);
    await progressSaved;
    // The resolved turn drops its routing hint. Retain the one admitted
    // clarification locally for matching without storing another transcript.
    const proposal=await submission?.suggestProject?.(saved,{...initial,interpret},result,lookup??result.lookup);
    completed=await editTurn((current,s,library)=>{
      const turn=s.turns.find(t=>t.id===requestId);
      if(!turn||turn.result||stopped())throw Error('本次整理已停止。');
      if(calendar&&s.kind==='note')checkScheduleBinding(current,calendar.projects,turn);
      if(!sameTripRequest(s,turn))throw Error('旅行条件或归属已变化，请在当前项目重新提问。');
      if(turn.operation&&!currentOperation(current,turn))throw Error('行程已更新，请按最新安排重新核对。');
      if(interpret&&turn.interpret){
        Object.assign(turn,fields());
        if(result.mode==='ideas'&&result.shape.places.length){
          setKind(s);
          turn.resolved=true;
          delete turn.interpret;
        }
      }
      if(turn.work?.action==='study'){
        checkResearchStep(current,turn.work);
        if(turn.work.research?.phase!=='write'){
          const outline=readResearchOutline(result.work?.outline);
          if(!outline||!result.work)throw Error('未收到完整研究提纲，原稿和批注已保留，请重试。');
          result.work.outline=outline;
          result.work.blocks=[];
          delete result.work.changes;
          result.work.updates=[];
        }else if(!matchesResearchDraft(outlineReview(current)!.outline,result.work)){
          throw Error('初稿章节与确认的提纲不符，请重试。原文未改动。');
        }
      }
      const checked=checkedDraft(turn,result);
      if(turnFocus(turn))turn.findings=tripFindings(current,turn,checked);
      if(turn.filledDays&&checked===turn.candidates&&checked.shape.days.length===turn.filledDays)
        throw Error('后续回复与已填入的行程不一致，请核对后继续。');
      turn.result=withOpenedAlbums(checked,turn.candidates);
      if(turn.methodPlan?.stage==='clarify')turn.result.clarification=true;
      if(photoBrief){
        const pages=checkedPhotoPages(turn);
        if(!pages||!turn.result.shape.answer.trim()||pages.some(p=>!current.attachments.some(f=>f.id===p.fileId)))
          throw Error('照片与逐图摘录没有一一对应，请重新生成。');
        for(const old of s.turns)if(old.photoCheckpoint&&old.memoryScope===turn.memoryScope&&
          JSON.stringify(old.media?.imageIds)===JSON.stringify(turn.media?.imageIds))delete old.photoCheckpoint;
        const body=current.revision===saved.revision&&current.body===saved.body&&initialPhotoBody(current,turn);
        if(body){
          saveText(current,current.title,body);
          if(s.work)stampPaper(s.work,readPaper(current),current.revision);
          turn.applied=true;
        }
      }
      if(turn.result.catalog?.outline)delete turn.outline;
      if(proposal&&!s.work&&!current.specProjectId&&s.turns.at(-1)===turn)turn.projectProposal=proposal;
      if(!resume&&(result.stats.length||result.catalog?.outline)){
        turn.timing=timing;
      }
      delete turn.candidates;
      if(turn.updateView&&(turn.mode==='ideas'||turn.mode==='explore')){
        turn.addedPlaces=studioPlaces(s).filter(p=>p.turn===turn.id&&!p.earlierIdea&&!p.rounds?.some(id=>id!==turn.id)).length;
      }
      if(turn.page)return;
      applySlideAnswer(current,saved,turn);
      fillEmptyItinerary(current,s,turn,note,library);
      if(work&&turn.work&&s.work){
        if(result.work){
          const offer=!discussionStage(turn.methodPlan?.stage)&&makeOffer(work,result.work,turn.id);
          if(offer){turn.work.offer=offer;s.work.pending=turn.id;}
          delete turn.work.base;
          result.work.blocks=[];
        }
        return;
      }
      // An automatically routed follow-up is a preview, even if the initial body is still just the seed.
      if(!discussionStage(turn.methodPlan?.stage)&&!interpret&&!turn.resolved&&(!profile||s.turns.length===1)&&current.revision===saved.revision&&current.projectTripPlan?.revision===saved.projectTripPlan?.revision&&
        canSync(current)&&mode==='write'&&s.kind!=='travel'&&!s.generated&&!documentAppendix(s)&&(!current.projectTripPlan||
          !s.activePlanId&&!current.projectTripPlan.days.some(d=>d.items.length)||
          s.turns.find(t=>t.id===s.activePlanId)?.planRevision===current.projectTripPlan.revision))installDraft(current,s,turn);
    });
    if(initial.dialogue&&result.catalog?.providers?.includes('open')){
      const receipt={noteId:id,requestId,revision:result.revision};
      // This only collects work already authorized for the saved question.
      // Keep temporary discovery results in the same in-memory preview.
      void desktopHost()?.travelPlaces?.({kind:'photos',question:'',...receipt}).then(({additions})=>{
        if(!additions?.length)return;
        return mutateStudio(id,library=>{
          const studio=library.notes.find(n=>n.id===id&&!n.archivedAt)?.studio;
          if(studio)attachPlacePhotos(studio,receipt,additions);
        },true);
      }).catch(()=>{});
    }
  }catch(ex){
    if(!active)throw ex;
    if(discovery&&!readDiscovery(id)&&stopped())return;
    const cancelled=stopped(),timing=clock.finish();
    await progressSaved;
    const covers=ownJob()?.progress.covers;
    const message=ex instanceof Error?ex.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/,''):'未收到回复。';
    await editTurn((_,s)=>{
      const t=s.turns.find(v=>v.id===requestId);
      if(t&&!sameTripRequest(s,t)&&!t.result){
        t.stopped=true;t.error='旅行条件或归属已变化，已停止本次更新。';
        return;
      }
      // Keep covers already shown if this batch was stopped before the
      // reference or map pass delivered its final receipt.
      if(!t?.result&&t?.candidates&&(t.candidates.mode==='ideas'||t.candidates.coverOnly)){
        for(const c of covers??[])appendIdeaPhotos(t.candidates,c.id,[c.photo],true);
      }
      if(t?.candidates?.planning&&!t.result){
        const draft=t.candidates;
        const state=draft.planning!;
        for(const key of ['sources','route','costs'] as const)if(['waiting','running'].includes(state[key]))state[key]='partial';
        if(draft.shape.days.length===state.total){
          draft.shape.check.push(cancelled?'已停止后台核对，未核实的班次和费用请另行确认。':'部分核对未完成，请确认班次和费用。');
          t.result=draft;delete t.candidates;
        }else{
          t.error=cancelled?'已停止。':message.slice(0,180);
          t.stopped=cancelled;
        }
      }else if(t?.candidates?.catalog?.ready&&!t.result){
        // The Agent may stop or be unavailable after the user has already
        // pinned one of these cards. Keep that exact batch and its identity.
        const {ready:_,...catalog}=t.candidates.catalog;
        t.result={...t.candidates,catalog:{...catalog,advice:cancelled?'stopped':'failed'}};
        delete t.candidates;
        if(timing.acceptedMs!==undefined)t.timing=timing;
      }else if(t?.applied&&t.candidates&&!t.result){
        t.result=t.candidates;delete t.candidates;
      }else if(t&&!t.result){
        const reason=t.dialogue?(cancelled?'已停止更新':'未能完成更新'):mode==='ideas'?(cancelled?'已停止补充资料和实景图':'未能补齐资料和实景图'):(cancelled?'已停止补图':'未能补齐图片');
        t.error=t.candidates?reason+'，已找到的地点保留在想法中。':cancelled?'已停止，原话已保留。':message.slice(0,320);
        t.stopped=cancelled;
        // An interrupted request has no receipt. Retain its measured wait
        // only if the source actually acknowledged this submission.
        if(!resume&&timing.acceptedMs!==undefined)t.timing=timing;
      }
    });
  }finally{
    off?.();
    publish();
  }
  if(completed&&mode==='plan'&&!work&&!reference&&!query&&!pictures&&!submission?.sources&&
    !studioJob(id)&&!afterPlan&&completed.revision===note.revision){
    const follow=nextFlight(completed,requestId);
    if(follow)await runStudioTurn(completed,'flights',follow,undefined,undefined,{agentConnectionId},requestId);
  }
}
