import {sharedStopNote} from '../tripEdits';
import {hashText} from '../contentHash';
import {choiceSummary,collectionReview,materialBasis,visibleCollection} from '../collectionChoices';
import type {KnowledgeLibrary} from '../knowledgeNotes';
import type {ChatNote} from '../projectChatRecords';
import {guideChapterKey,guideSourceHash,itineraryChapter} from '../guideChapter';
import {validDay} from '../stayChoices';
import {nextDate} from '../timeline';
import type {Snapshot} from '../types';
import {studioPlaces} from '../travelStudio';
import {tripInputs,visibleTripItem} from './tripInputs';
import {readProjectCollection} from './projectSpaceCollection';

const excerpt=(text:string,n:number)=>{
  const value=text.replace(/data:[^\s,]+;base64,[A-Za-z0-9+/=]+/giu,'[附件]').trim();
  return value.length>n?value.slice(0,n)+'…':value;
};
function chapter(note:ChatNote|undefined,id:string,title:string,text:string){
  const edit=note?.projectGuideEdits?.[guideChapterKey(undefined,id)];
  return edit && edit.sourceHash===guideSourceHash({title,text}) ?
    {title:edit.title,text:edit.text,edited:true}:{title,text};
}

export function projectSources(library:KnowledgeLibrary,snapshot:Snapshot|string){
  return projectReview(library,snapshot).sources;
}
function projectReview(library:KnowledgeLibrary,snapshot:Snapshot|string,candidates=library.notes){
  const id=typeof snapshot==='string'?snapshot:snapshot.project.id;
  const {note,linked,items:all}=readProjectCollection(library,id,typeof snapshot==='string'?undefined:snapshot,candidates);
  const items=visibleCollection(all,note);
  return {linked,sources:{note,items,...collectionReview(items,note)}};
}

// Shared by live planning, project questions, the durable ledger and task dispatch.
// Never send the surrounding notebook, files, hidden material, or an obsolete day by position.
export function projectPlanContext(library:KnowledgeLibrary,snapshot:Snapshot|string,candidates=library.notes) {
  const {linked,sources:{note,items,dates,issues}}=projectReview(library,snapshot,candidates);
  const plan=note?.projectTripPlan;
  const guide=note?.projectOutcome??note?.projectOutcomeDraft;
  const materialIds=new Set(items.map(row=>row.id));
  const edit=note?.projectGuideEdits?.[guideChapterKey(undefined,'organized-outcome')];
  const pinned=guide&&edit?.sourceHash===guideSourceHash({title:guide.title,text:guide.body})?edit.sourceEdition:undefined;
  const available=(guide?.materialBasis||pinned?.materialBasis)&&new Set(materialBasis(items,note));
  const usable=guide && !guide.sources?.some(row=>row.materialId&&!materialIds.has(row.materialId))
    && !guide.materialBasis?.some(stamp=>!available?.has(stamp));
  const visible=!pinned?.sources.some(row=>row.materialId&&!materialIds.has(row.materialId))&&
    !pinned?.materialBasis?.some(stamp=>!available?.has(stamp));
  const report=usable&&visible ? chapter(note,'organized-outcome',guide.title,guide.body):undefined;
  const travel=usable?guide.travel:undefined;
  const rows=plan?.days.map((day,index)=>{
    const section=itineraryChapter(plan,index,travel);
    const view=chapter(note,section.id,section.title,section.text);
    const entries=day.items.filter(item=>visibleTripItem(plan,item))
      .map(item=>[item.visitTime?.start,item.title,item.place?.label,sharedStopNote(item),item.body].filter(Boolean).join(' ')).filter(Boolean);
    const title=view.edited?view.title:day.title;
    if(!entries.length&&!title&&!view.text.trim())return;
    return {day:index+1,date:dates.start?nextDate(dates.start,index):undefined,title,
      arranged:entries.join('\n'),report:view.text,edited:view.edited};
  })??travel?.days.map(row=>({day:row.day,date:travel.startDate&&validDay(travel.startDate)?nextDate(travel.startDate,row.day-1):undefined,
    title:'',arranged:'',report:row.text,edited:false}))??[];
  const active=rows.filter((row):row is NonNullable<typeof row>=>!!row);
  // Give every populated day space, including the last one in a long or sparse plan.
  const perDay=Math.max(84,Math.min(1400,Math.floor(12000/Math.max(1,active.length))));
  const days=active.map(row=>({...row,title:excerpt(row.title??'',100),
    arranged:excerpt(row.arranged,row.report?Math.floor(perDay/2):perDay),
    report:excerpt(row.report,row.arranged?Math.floor(perDay/2):perDay)}));
  const priority=new Set(issues.flatMap(issue=>issue.options.map(o=>o.id)));
  const material=items.filter(item=>!item.flight&&!item.projectFile).sort((a,b)=>
    Number(priority.has(b.id))-Number(priority.has(a.id))||
    Number(!!note?.collectionEdits?.[b.id]?.adopted)-Number(!!note?.collectionEdits?.[a.id]?.adopted));
  const selections=material.slice(0,24).map(item=>{
    const change=note?.collectionEdits?.[item.id];
    return {title:excerpt(item.title,100),text:excerpt(item.text,priority.has(item.id)?820:340),
      at:item.at,status:change?.adopted?'用户采用的资料':'收藏线索',memo:change?.memo&&excerpt(change.memo,240)};
  });
  const studio=linked?.studio;
  const saved=studio&&studio.favorites.length?studioPlaces(studio).filter(p=>studio.favorites.includes(p.key)):[];
  const favorites=saved.slice(0,48).map(p=>({title:excerpt(p.name,90),region:excerpt(p.region,80),kind:excerpt(p.kind,48)}));
  const inputs=tripInputs(studio,plan);
  if(!report && !days.length && !selections.length && !issues.length && !favorites.length && !inputs)return;
  const choices=choiceSummary(issues);
  const status=issues.some(row=>!row.selected)?'含待比较方案，不能据此定案':
    choices.length?'已选事项以用户取舍为准，报告可能仍在更新':'按现有资料整理，未代表预订或授权';
  const sourceNoteIds=[...new Set([note?.id,linked?.id,...items.map(item=>item.noteId)].filter((id):id is string=>!!id))];
  return {projectId:typeof snapshot==='string'?snapshot:snapshot.project.id,status,sourceNoteIds,
    ...inputs&&{inputs},...studio?.work?.owner?.sub&&{sub:studio.work.owner.sub},
    ...(report&&{outcome:{title:excerpt(report.title,160),body:excerpt(report.text,5000),edited:report.edited||guide!.manual,at:pinned?.at??guide!.at}}),
    ...(days.length||dates.first||dates.last?{dates,days}:{}),
    ...(favorites.length&&{favorites,favoriteStatus:'本次想去的地点，未代表已安排或预订'}),selections,total:material.length,choices};
}

export function planRevision(plan:ReturnType<typeof projectPlanContext>,flights:unknown){
  return plan||flights?hashText(JSON.stringify([plan,flights])):undefined;
}
