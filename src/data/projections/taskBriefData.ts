import { explicitNoteDeliverable, noteRequirement } from '../noteRequirement';
import type {IntakeReport} from '../noteTaskIntake';
import { taskKey } from '../collaboration';
import { isDefaultAcceptanceCriterion } from '../taskBriefFields';
import { hashText } from '../contentHash';
import type { KnowledgeNote, KnowledgeLibrary } from '../knowledgeNotes';
import { methodFor } from '../results';
import type { Snapshot, Task, WorkItem } from '../types';
import type { InboxRow } from './agentInboxData';
import { methodEvidence } from './analysisTaskEvidence';
import type { AnalysisTaskRun } from './analysisTaskExecution';
import type { MaterialFile } from './outcomeMaterials';
import { analysisNoteId } from '../projectAnalysisIdentity';
import { publishedArtifactFiles } from './publishedMaterial';
import { buildProjectBranches } from './projectBranches';
import { taskDeliveries, type TaskDelivery } from './projectTaskDeliveries';

export type BriefSection='background'|'plan'|'deliverable';
export type BriefRef={id:string;project:string;task:string;item?:string;signature:string;title:string;source:string};
export type BriefPart={version:number;text?:string;extra:MaterialFile[];hidden:string[];refs:BriefRef[]};
export type BriefBook=Record<string,Partial<Record<BriefSection,BriefPart>>>;
export type BriefNote=KnowledgeNote & {projectTaskBriefs?:BriefBook};
export type BriefSource={ref:BriefRef;body:string;files:MaterialFile[];links:{label:string;url:string}[];delivery?:TaskDelivery};
export const criteriaEditReason='用户编辑验收标准';
export const blankPart:BriefPart={version:0,extra:[],hidden:[],refs:[]};
export const briefKey=(task:string,item?:string)=>JSON.stringify([task,item??null]);
export const fileKey=(f:MaterialFile)=>JSON.stringify([f.storage,f.file.id,f.published?.contentHash??f.file.sha256??'']);
export const refKey=(r:BriefRef)=>JSON.stringify([r.project,r.task,r.item??null,r.id,r.signature]);
export const scopedFiles=(project:string,files:MaterialFile[])=>Array.from(new Map(files.filter(f=>f.storage===project).map(f=>[fileKey(f),f])).values());
export function briefBook(library:KnowledgeLibrary,project:string):BriefBook {
  return (library.notes.find(n=>n.id===analysisNoteId(project) && !n.archivedAt) as BriefNote|undefined)?.projectTaskBriefs??{};
}
function cardSpec(snapshot:Snapshot,taskId:string,itemId?:string) {
  const owner=snapshot.collaboration?.tasks[taskKey(taskId,itemId)];
  return owner && snapshot.collaboration?.specs.find(s=>s.key===owner.key && s.revision===owner.specRevision);
}

/** The same saved overrides and scoped files drive the material prompt and
 * the desktop hand-off. An intentionally emptied card overrides the old text. */
export function taskCard(snapshot:Snapshot,library:KnowledgeLibrary,task:Task,itemId?:string) {
  const projectId=snapshot.project.id;
  const stored=briefBook(library,projectId)[briefKey(task.id,itemId)]??{};
  const base=!itemId?task.brief:undefined;
  const value=(key:BriefSection)=>stored[key]?.text??base?.[key]??'';
  // Editing or clearing acceptance criteria revises the collaboration spec.
  // The creation brief is preserved as history, even when the latest edit is blank.
  const spec=cardSpec(snapshot,task.id,itemId);
  const criteria=spec?.reason===criteriaEditReason?spec.criteria.filter(c=>!isDefaultAcceptanceCriterion(c)):base?.criteria??[];
  const fields={background:value('background'),plan:value('plan'),deliverable:value('deliverable'),criteria};
  const files=scopedFiles(projectId,Object.values(stored).flatMap(part=>part.extra))
    .filter(file=>file.storage===projectId).map(({file})=>file);
  return {fields,files};
}

export function inheritedBrief(snapshot:Snapshot,task:Task,row?:InboxRow,run?:AnalysisTaskRun,item?:WorkItem,intake?:IntakeReport) {
  const entity=item??task,method=methodEvidence(snapshot,task,run,row?.session,item);
  const original=methodFor(snapshot,task.id,item??null);
  const spec=cardSpec(snapshot,task.id,item?.id);
  const sourceText=method.inputs.map(i=>i.original).filter(Boolean).join('\n\n');
  const background=method.summary || sourceText || spec?.goal || item?.expected || (!item && task.originalTitle) || '';
  const plan=original.doc?.sections.map(section=>[section.title,...section.lines.map(line=>line.text)].filter(Boolean).join('\n')).join('\n\n') ||
    [method.logic,...method.steps.map(step=>[step.fromTitle+' → '+step.toTitle,step.detail].filter(Boolean).join('\n'))].filter(Boolean).join('\n\n');
  const files=scopedFiles(snapshot.project.id,[...(entity.attachments??[]),...(entity.inputs??[]).flatMap(i=>i.attachments??[])].map(file=>({storage:snapshot.project.id,file,owner:{kind:'task' as const,taskId:task.id,itemId:item?.id}})));
  const requirement=(entity.inputs??[]).map(input=>input.noteSource?.selection?.quote ?? input.text);
  const explicit=requirement.map(explicitNoteDeliverable).filter(Boolean).join('\n\n');
  const saved=!item ? task.brief : undefined;
  const deliverable=saved?.deliverable || item?.expected || explicit || intake?.deliverable || snapshot.projectPlanning?.tasks[taskKey(task.id,item?.id)]?.deliverable ||
    noteRequirement(requirement.join('\n') || entity.title).deliverable;
  return {background:saved?.background || intake?.background || background,plan:saved?.plan || intake?.acceptancePlan || plan,deliverable,files,
    criteria:spec?.reason===criteriaEditReason ? spec.criteria : [...new Set([...(saved?.criteria??[]),...(intake?.criteria??[]),...(spec?.criteria??[]),...method.criteria])]};
}
export function briefSources(snapshot:Snapshot,runs:Readonly<Record<string,AnalysisTaskRun>>={}) {
  const branches=buildProjectBranches(snapshot,runs),names=new Map<string,string>(),sources:BriefSource[]=[],project=snapshot.project.id;
  for(const b of branches) {
    const parent=b.parentKey && (names.get(b.parentKey)||b.parentTitle);
    const path=parent?parent+' › '+b.title:b.title;
    names.set(b.key,path);
    function push(id:string,title:string,body:string,files:MaterialFile[],links:{label:string;url:string}[],stamp:string,delivery?:TaskDelivery) {
      const signature=hashText(JSON.stringify([id,stamp,body,files.map(fileKey),links]));
      sources.push({ref:{id,task:b.taskId,item:b.itemId,project,signature,title,source:path},body,files,links,delivery});
    }
    for(const d of taskDeliveries(snapshot,b.taskId,b.itemId)){
      if(d.result && !b.row.results.some(r=>r.record.id===d.result!.record.id || (r.artifactId && r.artifactId===d.result!.artifactId)))continue;
      const original=d.artifact??d.result?.record;
      if(!original)continue;
      const body=d.artifact?.body??d.result?.record.text??'';
      const pins=d.artifact?publishedArtifactFiles(snapshot,d.artifact):{};
      const owner:MaterialFile['owner']=d.artifact ? {kind:'artifact',id:d.artifact.id,hash:d.artifact.hash} :
        d.result ? {kind:'result',id:d.result.record.id,taskId:b.taskId,itemId:b.itemId} : undefined;
      const files=(original.attachments??[]).map(file=>({storage:project,file,outputId:original.outputId,published:pins[file.id],owner}));
      push(d.id,d.title,body,files,original.links??[],d.at+' '+(d.artifact?.hash??''),d);
    }
    const run=!b.itemId?runs[b.taskId]:undefined;
    if(run?.phase==='completed' && run.result && !sources.some(s=>s.ref.task===b.taskId&&!s.ref.item&&s.body===run.result))
      push('local-result',b.title,run.result,[],[],run.updatedAt);
  }
  return sources;
}
export function availableBriefFiles(snapshot:Snapshot,book:BriefBook,sources:BriefSource[]) {
  const project=snapshot.project.id;
  const items=buildProjectBranches(snapshot).map(branch=>branch.item??branch.task);
  const original=[...(snapshot.project.attachments??[]),...items.flatMap(t=>[...(t.attachments??[]),...(t.inputs??[]).flatMap(i=>i.attachments??[])])];
  return scopedFiles(project,[...original.map(file=>({storage:project,file})),...sources.flatMap(s=>s.files),
    ...Object.values(book).flatMap(scope=>Object.values(scope).flatMap(part=>part.extra??[]))]);
}
export function activeBriefRefs(snapshot:Snapshot, refs:BriefRef[]) {
  return refs.filter(ref=>ref.project===snapshot.project.id && snapshot.tasks[ref.task] &&
    (!ref.item || snapshot.orchestrations?.[ref.task]?.items[ref.item]));
}
