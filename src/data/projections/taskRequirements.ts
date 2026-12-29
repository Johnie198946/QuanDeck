import { clean, isLocalOnly } from '../chat/privacy';
import { taskKey } from '../collaboration';
import type { ChatNote } from '../projectChatRecords';
import { isDefaultAcceptanceCriterion } from '../taskBriefFields';
import type { Snapshot } from '../types';
import type { BriefNote } from './taskBriefData';

export type CriterionCard = {
  title:string; summary:string; detail:string; version:number;
  tags:{text:string; tone:'blue'|'green'|'amber'|'violet'}[];
};
export type CriteriaNote = ChatNote & BriefNote & {projectCriteriaCards?:Record<string,CriterionCard>};
export const criterionKey=(scope:string,text:string)=>JSON.stringify([scope,text]);
export const briefKey=(task:string,item?:string)=>JSON.stringify([task,item??null]);
export const criteriaEditReason='用户编辑验收标准';
type Spec={reason?:string;criteria:string[]};

// A revised (including deliberately emptied) list supersedes intake and creation history.
export function activeCriteria(spec?:Spec,original?:string[],intake?:string[]) {
  return spec?.reason===criteriaEditReason ? spec.criteria :
    [...new Set([...(original??[]),...(intake??[]),...(spec?.criteria??[])])];
}

export function cardSpec(snapshot:Snapshot,taskId:string,itemId?:string) {
  const owner=snapshot.collaboration?.tasks[taskKey(taskId,itemId)];
  return owner && snapshot.collaboration?.specs.find(s=>s.key===owner.key && s.revision===owner.specRevision);
}

export function requirementText(value?:string) {
  return typeof value==='string' && !isLocalOnly(value) ? clean(value) : '';
}

// Only project-scoped card text crosses this boundary. Never serialize the
// analysis note, attachment locations, reference bodies or presentation colors.
export function savedTaskRequirements(snapshot:Snapshot,note:CriteriaNote|undefined,taskId:string,itemId?:string,
  spec=cardSpec(snapshot,taskId,itemId)) {
  if(!note || note.archivedAt || !snapshot.tasks[taskId] || snapshot.project.deletedAt)return;
  const key=taskKey(taskId,itemId);
  const book=note.projectTaskBriefs?.[briefKey(taskId,itemId)];
  const criteria=activeCriteria(spec,!itemId?snapshot.tasks[taskId].brief?.criteria:undefined,
    !itemId?note.projectTaskIntakes?.[taskId]?.report?.criteria:undefined);
  const criterionNotes=criteria.flatMap(original=>{
    if(isDefaultAcceptanceCriterion(original))return [];
    const card=note.projectCriteriaCards?.[criterionKey(key,original)];
    if(!card || !Number.isSafeInteger(card.version) || card.version<1)return [];
    const title=requirementText(card.title),summary=requirementText(card.summary),detail=requirementText(card.detail);
    const tags=Array.isArray(card.tags)?card.tags.map(t=>requirementText(t?.text)).filter(Boolean).slice(0,6):[];
    if(!title&&!summary&&!detail&&!tags.length)return [];
    return [{original:requirementText(original),version:card.version,
      ...(title&&title!==original&&{title}),...(summary&&{summary}),...(detail&&{detail}),...(tags.length&&{tags})}];
  });
  const value=(name:'background'|'plan'|'deliverable')=>{
    const text=book?.[name]?.text;
    return typeof text==='string'?requirementText(text):undefined;
  };
  const background=value('background'),plan=value('plan'),deliverable=value('deliverable');
  if(!criterionNotes.length && background===undefined && plan===undefined && deliverable===undefined)return;
  return {background,plan,deliverable,...(criterionNotes.length&&{criterionNotes})};
}
export type TaskRequirements=NonNullable<ReturnType<typeof savedTaskRequirements>>;

export function projectTaskRequirements(snapshot:Snapshot,note?:CriteriaNote) {
  if(!note?.projectCriteriaCards&&!note?.projectTaskBriefs)return;
  const entries:[string,TaskRequirements][]=[];
  const specs=new Map(snapshot.collaboration?.specs.filter(s=>
    snapshot.collaboration?.tasks[s.key]?.specRevision===s.revision).map(s=>[s.key,s]));
  function add(task:string,item?:string) {
    const key=taskKey(task,item);
    const saved=savedTaskRequirements(snapshot,note,task,item,specs.get(key));
    if(saved)entries.push([key,saved]);
  }
  for(const task of Object.values(snapshot.tasks)){
    add(task.id);
    for(const item of Object.values(snapshot.orchestrations?.[task.id]?.items??{}))add(task.id,item.id);
  }
  return entries.length?Object.fromEntries(entries):undefined;
}
