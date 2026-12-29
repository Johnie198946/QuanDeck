import { clean, isLocalOnly } from '../chat/privacy';
import { needsSplitReview } from '../splitReview';
import { taskKey } from '../collaboration';
import { analysisNoteId } from '../projectAnalysisIdentity';
import type { KnowledgeNote } from '../knowledgeNotes';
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
type Spec={reason?:string;criteria:string[];key?:string;revision?:number};

export function criteriaRevised(spec?:Spec,snapshot?:Snapshot){
  // Reassigning the task or changing its goal creates another spec revision,
  // even if the edited (possibly empty) acceptance list has stayed intact.
  return spec?.reason===criteriaEditReason || !!(spec?.key&&spec.revision&&spec.revision>1&&
    snapshot?.collaboration?.specs.some(row=>row.key===spec.key&&row.revision<spec.revision!&&row.reason===criteriaEditReason));
}

// A revised (including deliberately emptied) list supersedes intake and creation history.
export function activeCriteria(spec?:Spec,original?:string[],intake?:string[],snapshot?:Snapshot) {
  return spec&&criteriaRevised(spec,snapshot) ? spec.criteria :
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
  if(!note || note.id!==analysisNoteId(snapshot.project.id) || note.archivedAt || !snapshot.tasks[taskId] || snapshot.project.deletedAt)return;
  const key=taskKey(taskId,itemId);
  const book=note.projectTaskBriefs?.[briefKey(taskId,itemId)];
  const criteria=activeCriteria(spec,!itemId?snapshot.tasks[taskId].brief?.criteria:undefined,
    !itemId&&note.projectTaskIntakes?.[taskId]?.status==='ready'?note.projectTaskIntakes[taskId].report?.criteria:undefined,snapshot);
  const criterionNotes=criteria.flatMap(original=>{
    if(isDefaultAcceptanceCriterion(original)||!requirementText(original))return [];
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

type Intake={criteria?:string[];acceptancePlan?:string;deliverable?:string;background?:string};
type Cards=TaskRequirements['criterionNotes'];

/** Resolve the visible fields without rewriting the versioned spec. Omitted
 * fields inherit their source. A saved empty field explicitly clears it. */
export function resolveRequirements(snapshot:Snapshot,taskId:string,itemId:string|undefined,
  spec:Spec|undefined,saved:TaskRequirements|undefined|null,intake?:Intake) {
  const task=snapshot.tasks[taskId],key=taskKey(taskId,itemId);
  const entry=snapshot.collaboration?.tasks[key];
  const item=itemId?snapshot.orchestrations?.[taskId]?.items[itemId]:undefined;
  const root=snapshot.collaboration?.tasks[taskId];
  if(!task || task.manualClosure || snapshot.project.deletedAt || snapshot.deletedTasks?.[taskId] ||
      needsSplitReview(snapshot,task) || root?.archived || root?.status==='cancelled' || entry?.archived || entry?.status==='cancelled' ||
      (itemId && (!item || snapshot.deletedWorkItems?.[key] || item.status==='cancelled')))return;
  const base=!itemId?task.brief:undefined;
  const criteria=activeCriteria(spec,base?.criteria,intake?.criteria,snapshot)
    .filter(c=>!isDefaultAcceptanceCriterion(c)).map(requirementText).filter(Boolean);
  // The notebook index can lag a spec change. Orphans must not reappear.
  const byOriginal=new Map(saved?.criterionNotes?.map(c=>[c.original,c]));
  const criterionNotes=criteria.flatMap(text=>byOriginal.get(text)??[]);
  return {
    background:requirementText(saved?.background??(base?.background||intake?.background)),
    plan:requirementText(saved?.plan??(base?.plan||intake?.acceptancePlan)),
    deliverable:requirementText(saved?.deliverable??(base?.deliverable||item?.expected||intake?.deliverable||snapshot.projectPlanning?.tasks[key]?.deliverable)),
    criteria,...(criterionNotes.length&&{criterionNotes}),
  };
}

/** A supplied library is authoritative even when the analysis note was just
 * removed. Snapshot-only readers share the synchronized project index. */
export function taskRequirementsReader(snapshot:Snapshot,notes?:readonly KnowledgeNote[]){
  const id=analysisNoteId(snapshot.project.id);
  const note=notes?.find(n=>n.id===id&&!n.archivedAt) as CriteriaNote|undefined;
  const cached=notes?undefined:snapshot.project.notebookMemory;
  const intakes=new Map(cached?.taskIntakes?.map(i=>[i.taskId,i.report]));
  const specs=new Map(snapshot.collaboration?.specs.filter(s=>
    snapshot.collaboration?.tasks[s.key]?.specRevision===s.revision).map(s=>[s.key,s]));
  return (taskId:string,itemId?:string)=>{
    const key=taskKey(taskId,itemId),spec=specs.get(key);
    const saved=notes?savedTaskRequirements(snapshot,note,taskId,itemId,spec):cached?.taskRequirements?.[key];
    const intake=note?.projectTaskIntakes?.[taskId];
    return resolveRequirements(snapshot,taskId,itemId,spec,saved,
      itemId?undefined:intake?.status==='ready'?intake.report:intakes.get(taskId));
  };
}

export type CurrentRequirements=ReturnType<typeof resolveRequirements>;

/** Editing an expected result replaces its creation default. A separate
 * delivery in the project plan is still binding for reply-only closure. */
export function requiredDeliveries(snapshot:Snapshot,taskId:string){
  return [snapshot.project.notebookMemory?.taskRequirements?.[taskId]?.deliverable??snapshot.tasks[taskId]?.brief?.deliverable,
    snapshot.projectPlanning?.tasks[taskId]?.deliverable].filter((v):v is string=>!!v);
}

// A saved check, plan, or requested product must not disappear when an
// otherwise reply-only task is evaluated for automatic completion.
export function hasSavedChecks(snapshot:Snapshot,taskId:string){
  const saved=snapshot.project.notebookMemory?.taskRequirements?.[taskId];
  if(!saved)return false;
  const current=resolveRequirements(snapshot,taskId,undefined,cardSpec(snapshot,taskId),saved,
    snapshot.project.notebookMemory?.taskIntakes?.find(t=>t.taskId===taskId)?.report);
  return !!(current&&(current.criterionNotes?.length||saved.plan?.trim()));
}

/** Keep the formal text, order and check indices intact. Only decorate
 * display and reading copies, never a spec, decision, or evidence key. */
export function criterionWithNotes(text:string,cards:Cards){
  const card=cards?.find(c=>c.original===text);
  return card?[text,card.title,card.summary,card.detail,card.tags?.join(' · ')].filter(Boolean).join('\n'):text;
}

// The dispatch copy belongs to this submission only. Never reconstruct an
// old review from today's cards, even if the spec revision has not changed.
export function submissionRequirements(snapshot:Snapshot,submission?:{key:string;specRevision:number;runId?:string}){
  const c=snapshot.collaboration;
  const run=submission?.runId&&c?.runs[submission.runId];
  if(!submission||!run||run.key!==submission.key||run.specRevision!==submission.specRevision)return;
  return c?.contextPackages.find(row=>row.id===run.contextPackageId && row.key===run.key &&
    row.runId===run.id && row.specRevision===run.specRevision)?.taskRequirements;
}

export function savedRequirementsText(saved?:TaskRequirements|null){
  if(!saved)return '';
  return [
    ...saved.criterionNotes?.map(c=>'验收说明：'+criterionWithNotes(c.original,[c]))??[],
    saved.plan&&'验收方案：'+saved.plan,saved.deliverable&&'预期成果：'+saved.deliverable,
  ].filter(Boolean).join('\n');
}

export function readableCriteria(view:{criteria:string[];authoredCriteria?:string[];criterionNotes?:Cards}){
  return (view.authoredCriteria??view.criteria).map(text=>criterionWithNotes(text,view.criterionNotes));
}

export function requirementSections(view:CurrentRequirements){
  if(!view)return [];
  const fields=[
    ...readableCriteria(view).map(text=>({label:'验收要求',text})),
    {label:'预期成果',text:view.deliverable},{label:'验收方案',text:view.plan},{label:'任务背景',text:view.background},
  ];
  return fields.filter(field=>field.text);
}

export function requirementSummary(view:CurrentRequirements,knownCriteria?:readonly string[]){
  return requirementSections(view)
    .filter(({label,text})=>label!=='验收要求'||!knownCriteria?.includes(text))
    .map(({label,text})=>label+'：'+text).join('\n');
}

// Fixed-size summaries keep both the opening requirement and closing deadline.
// Only compact previews use this. Execution and exact search retain the text.
export function briefExcerpt(text:string,limit:number){
  if(text.length<=limit)return text;
  const mark='…（节选）…',left=Math.ceil((limit-mark.length)/2);
  return text.slice(0,left).replace(/[\uD800-\uDBFF]$/u,'')+mark+
    text.slice(left+mark.length-limit).replace(/^[\uDC00-\uDFFF]/u,'');
}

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
