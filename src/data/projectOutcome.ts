import {hashText} from './contentHash';
import type {KnowledgeLibrary} from './knowledgeNotes';
import type {ChatNote} from './projectChatRecords';
import {analysisNoteId} from './projectAnalysisIdentity';
import {outcomeGuideSources, type OutcomeGuide} from './outcomeGuide';
import {bindOutcomeDays, travelContext} from './travelOutcome';
import type {Snapshot,OutputAttachment} from './types';
import {routeStops,type GoogleNotePoint,type GoogleNoteRoute} from './noteMap';
import type {TripItem} from './tripPlan';

export const guideChapterKey=(versionId:string|undefined,chapterId:string)=>JSON.stringify([versionId??null,chapterId]);
export const guideSourceHash=(chapter:{title:string;text:string})=>hashText(JSON.stringify([chapter.title,chapter.text]));
const organizedChapter=guideChapterKey(undefined,'organized-outcome');
export const outcomeSourceHash=(guide:OutcomeGuide)=>guideSourceHash({title:guide.title,text:guide.body});

export function guideOwner(library:KnowledgeLibrary, project:Pick<Snapshot['project'],'id'|'name'>) {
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

/** Both paths commit against the latest library in one transaction. */
export function applyProjectOutcome(library:KnowledgeLibrary,snapshot:Snapshot,previous:string|undefined,guide:OutcomeGuide) {
  const note=guideOwner(library,snapshot.project);
  const current=note.projectOutcome ?? note.projectOutcomeDraft;
  if(note.projectOutcome?.id===guide.id && note.projectOutcome.sourceKey===guide.sourceKey)return note.projectOutcome;
  if(current?.id!==previous)throw Error('成果笔记已在另一窗口更新，请重新打开。');
  if(guide.travel){
    if(guide.sourceKey!==outcomeGuideSources(snapshot,library).sourceKey)throw Error('行程或资料已更新，请重新整理。');
    const travel=bindOutcomeDays(note,snapshot.project.name,guide.travel);
    guide={...guide,travel};
  }
  const edit=note.projectGuideEdits?.[organizedChapter];
  if(current && edit && edit.sourceHash===outcomeSourceHash(current)){
    // Keep user changes visible while unedited fields follow the new original.
    if(edit.title===current.title)edit.title=guide.title;
    if(edit.text===current.body)edit.text=guide.body;
    edit.sourceHash=outcomeSourceHash(guide);
  }
  note.projectOutcome={...guide};
  delete note.projectOutcomeDraft;
  // A new citation set or added day slots can change the available inputs.
  note.projectOutcome.sourceKey=outcomeGuideSources(snapshot,library).sourceKey;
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
    const images=(files:OutputAttachment[]=[])=>files.filter(file=>file.type.startsWith('image/')).map(file=>
      [fileKey(file),note.pictureGallery?.pictures[file.id]?.title]);
    for(const record of note.records??[])if(record.project?.id)
      add(record.project.id,[note.id,record.id,record.title,record.body,record.answerSnapshot,record.createdAt,images(record.attachments),routePhotos(record.tripMap)]);
    const attachments=note.projectQuotes?.length ? images(note.attachments) : undefined;
    for(const quote of note.projectQuotes??[])
      add(quote.projectId,[note.id,note.title,quote.id,quote.markdown||quote.text,quote.at,attachments]);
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

export function changedOutcomeProjects(previous:KnowledgeLibrary,latest:KnowledgeLibrary,owners:ReadonlyMap<string,string>){
  const before=inputRows(previous,owners),after=inputRows(latest,owners);
  return [...new Set([...before.keys(),...after.keys()])].filter(id=>JSON.stringify(before.get(id))!==JSON.stringify(after.get(id)));
}
