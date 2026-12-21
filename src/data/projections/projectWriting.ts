import type {Snapshot} from '../types';
import type {KnowledgeNote} from '../knowledgeNotes';
import {currentProduction,productionStep,productionLabels} from '../workProduction';
import {editionNames} from '../workEditions';
import {analysisNoteId} from '../projectAnalysisIdentity';

export function projectWriting(snapshot:Snapshot,notes:KnowledgeNote[]){
 const project=snapshot.project;
 if(!project.id||project.deletedAt)return [];
 return notes.flatMap(n=>{
   const s=n.studio,owner=s?.work?.owner;
   if(!s||n.archivedAt||owner?.project!==project.id||n.id===analysisNoteId(project.id))return [];
   const sub=owner?.sub&&snapshot.projectPlanning?.subprojects?.find(x=>x.id===owner.sub)?.name;
   const edition=s.work?.edition;
   const plan=currentProduction(s.work),step=productionStep(n);
   const kind=s.kind==='travel'?'travel':edition?.kind||plan?.brief.edition||'note';
   const label=s.kind==='travel'?(s.generated?'旅行手册':n.projectTripPlan?.days.length?'行程草案':'旅行想法'):plan&&step?[editionNames[plan.brief.edition],productionLabels[step]].join(' · '):edition?editionNames[edition.kind]:'工作笔记';
   return [{id:n.id,title:n.title||'无标题笔记',label,kind,sub,at:n.updatedAt,pending:!!s.work?.pending} as const];
 }).sort((a,b)=>b.at.localeCompare(a.at)||a.id.localeCompare(b.id));
}
