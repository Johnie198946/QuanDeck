import type {KnowledgeNote} from './knowledgeNotes';
import {tripDayLabel} from './tripSchedule';
import type {TravelOutcome} from './travelOutcome';
import type {TripPlan} from './tripPlan';
import {hashText} from './contentHash';

export const guideChapterKey=(versionId:string|undefined,chapterId:string)=>JSON.stringify([versionId??null,chapterId]);
export const guideSourceHash=(chapter:{title:string;text:string})=>hashText(JSON.stringify([chapter.title,chapter.text]));

// The editor, automatic organizer and Agent must use identical day identity and headings.
export function itineraryChapter(plan:TripPlan,index:number,travel?:TravelOutcome){
  const day=plan.days[index];
  const guide=travel?.days.find(row=>row.dayId?row.dayId===day.id:row.day===index+1);
  const heading=tripDayLabel(plan,index,guide?.text?travel?.startDate:undefined);
  return {id:'itinerary-'+day.id,title:day.title?heading+' · '+day.title:heading,
    text:guide?.text??'',pictureIds:guide?.pictureIds};
}

export function chapterView(note:KnowledgeNote|undefined,versionId:string|undefined,chapter:{id:string;title:string;text:string}) {
  const key=guideChapterKey(versionId,chapter.id);
  const figure=note?.projectGuideFigures?.[key];
  const edit=note?.projectGuideEdits?.[key];
  const current=edit?.sourceHash===guideSourceHash(chapter) ? edit : undefined;
  return {key,figure,edit:current,revision:edit?.revision,title:current?.title??chapter.title,
    text:current?.text??chapter.text,displayFigure:current?.figure===undefined?figure:current.figure??undefined};
}

/** Home and directory show the same saved text as the chapter reader. */
export function currentOutcomeText(note?:KnowledgeNote){
  const report=note?.projectOutcome??note?.projectOutcomeDraft;
  if(!report||!note||note.archivedAt)return;
  const view=chapterView(note,undefined,{id:'organized-outcome',title:report.title,text:report.body});
  return {title:view.title,text:view.text,at:view.edit?.sourceEdition?.at??report.at};
}
