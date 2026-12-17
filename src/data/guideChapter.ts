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
