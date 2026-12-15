import {publishedSlotFile} from '../../src/data/projections/publishedMaterial';
import { currentRelayReply, noteBriefingReply } from '../../src/data/relayReply';
import type { RuntimeAttachment } from '../../src/integration/desktop';
import { projectOutcomeTemplate, type OutcomeNoteTemplate } from '../../src/data/outcomeNoteTemplate';
import type { KnowledgeNote } from '../../src/data/knowledgeNotes';
import type {ChatNote} from '../../src/data/projectChatRecords';
import { chapterView } from './projectGuideEdits';
import { businessTasks } from '../../src/data/businessTasks';
import { taskKey } from '../../src/data/collaboration';
import type { PublishedAttachmentPreview } from '../../src/data/outputFiles';
import { listIntegrationSources, type IntegrationVersion } from '../../src/data/resultIntegration';
import { resultExcerpt } from '../../src/data/resultExcerpt';
import type { ResultRecord } from '../../src/data/results';
import type { Snapshot } from '../../src/data/types';

export function workspaceNoteTemplate(snapshot: Snapshot, collection: readonly {text:string}[], hasPlan:boolean) {
  const tasks = businessTasks(snapshot).filter(task => !snapshot.collaboration?.tasks[task.id]?.archived);
  return projectOutcomeTemplate(snapshot.project,tasks,collection,hasPlan);
}

type SourceTask = {key: string; id: string; itemId?: string; title: string; archived: boolean};
export interface GuideChapter extends ResultRecord {
  tasks: SourceTask[];
  pictureIds?: string[];
  outcome?: import('../../src/data/outcomeGuide').OutcomeGuide;
  confirmedBriefing?: {runId:string; files:RuntimeAttachment[]};
  publishedAttachment?: PublishedAttachmentPreview;
}

function projectPublications(snapshot: Snapshot) {
  const integration = snapshot.integration;
  if (!integration) return [];
  const eligible = Object.values(integration.bundles)
    .filter(bundle => bundle.purpose !== 'project_spec' && (!bundle.deliveryScopeKey || bundle.deliveryScopeKey === 'project'));
  const bundles=new Set(eligible.map(bundle=>bundle.id)),current=new Set(eligible.map(bundle=>bundle.publishedVersionId));
  return integration.versions.filter(version => bundles.has(version.bundleId) && version.purpose !== 'project_spec')
    .sort((a,b) => Number(current.has(b.id))-Number(current.has(a.id)) || b.at.localeCompare(a.at) || b.version-a.version);
}

function sourceTask(snapshot: Snapshot, id: string, key: string, title: string): SourceTask {
  const state = snapshot.collaboration?.tasks[key];
  const itemId = state?.workItemId ?? (key.startsWith(id + '::') ? key.slice(id.length + 2) : undefined);
  const archived = !snapshot.tasks[id] || !!snapshot.collaboration?.tasks[id]?.archived || !!state?.archived ||
    (!!itemId && !snapshot.orchestrations?.[id]?.items[itemId]);
  return {key,id,itemId,title,archived};
}

function publishedChapters(snapshot: Snapshot, version: IntegrationVersion): GuideChapter[] {
  const artifacts = new Map(snapshot.collaboration?.artifacts.map(item => [item.id,item]));
  return version.sections.map(section => {
    const tasks = new Map<string,SourceTask>();
    for (const pin of version.sourcePins.filter(pin => section.sourceIds.includes(pin.artifactId))) {
      tasks.set(pin.taskKey, sourceTask(snapshot,pin.taskId,pin.taskKey,pin.taskTitle));
    }
    const item = version.deliveryPublication?.items.find(item => item.slotId === section.id);
    const artifact = item?.artifactId ? artifacts.get(item.artifactId) : undefined;
    const chapter: GuideChapter = {
      id:section.id,title:section.title,text:section.body,at:version.at,tasks:[...tasks.values()],
    };
    const file = publishedSlotFile(version,item,artifact);
    if (file) {
      chapter.outputId=file.outputId;
      chapter.attachments=[file.file];
      chapter.publishedAttachment=file.preview;
    }
    return chapter;
  });
}

function confirmedBriefing(snapshot:Snapshot,task:Snapshot['tasks'][string]):GuideChapter|undefined {
  const reply = currentRelayReply(snapshot,task.id);
  if (!reply) return;
  const briefing = noteBriefingReply(snapshot,task,reply);
  if (!briefing?.confirmedAt) return;
  const {runId, files} = briefing;
  const origin = sourceTask(snapshot,task.id,task.id,task.title);
  if (origin.archived) return;
  const identity=[snapshot.project.id,task.id,reply.session.id,runId,reply.round.id];
  return {id:'confirmed-briefing:'+JSON.stringify(identity),title:task.title,text:reply.round.reply,at:reply.round.at,
    sessionId:reply.session.id,replyRoundId:reply.round.id,tasks:[origin],confirmedBriefing:{runId,files}};
}

/** Confirmed briefing replies belong to the working notebook. Published versions contain only their pinned chapters. */
export function projectGuideData(snapshot: Snapshot, versionId?: string, template?:OutcomeNoteTemplate) {
  const publications = projectPublications(snapshot);
  const version = publications.find(version => version.id === versionId) ?? publications[0];
  const tasks = new Map(businessTasks(snapshot).map(task => [task.id,task]));
  const ledger = snapshot.collaboration;
  const artifacts = new Map(ledger?.artifacts.map(item => [item.id,item]));
  const submissions = new Map(ledger?.submissions.map(item => [item.id,item]));
  const chapters = version ? publishedChapters(snapshot,version) : [];
  const pending: (GuideChapter & {status:string})[] = [];
  const publishedIds = new Set(publications.flatMap(publication => publication.sourcePins.map(pin => pin.artifactId)));
  const submittedIds = new Set(ledger?.submissions.map(submission => submission.artifactId));
  const representedOutputs = new Set(ledger?.artifacts
    .filter(artifact => publishedIds.has(artifact.id) || submittedIds.has(artifact.id))
    .map(artifact => artifact.outputId));
  for (const source of listIntegrationSources(snapshot)) {
    const task = tasks.get(source.taskId);
    const state = ledger?.tasks[source.taskKey];
    const artifact = artifacts.get(source.artifactId);
    if (!task || !state || !artifact || publishedIds.has(source.artifactId)) continue;
    const origin = sourceTask(snapshot,task.id,source.taskKey,source.taskTitle);
    if (origin.archived) continue;
    const row: GuideChapter = {
      id:artifact.id,title:source.title,text:source.body,at:artifact.createdAt,outputId:artifact.outputId,
      links:artifact.links,attachments:artifact.attachments,tasks:[origin],
    };
    if (source.eligible) {
      if (!version) chapters.push(row);
    } else if (submissions.get(state.latestSubmissionId ?? '')?.artifactId === artifact.id) {
      pending.push({...row,status:state.acceptedArtifactId === artifact.id ? '需重新核对' : '待验收'});
    }
  }
  for (const output of Object.values(snapshot.outputs ?? {})) {
    const task = tasks.get(output.taskId);
    if (!task || publishedIds.has(output.id) || representedOutputs.has(output.id)) continue;
    const item = output.workItemId && snapshot.orchestrations?.[task.id]?.items[output.workItemId];
    const origin = sourceTask(snapshot,task.id,taskKey(task.id,output.workItemId),item ? item.title : task.title);
    if (origin.archived) continue;
    pending.push({id:output.id,outputId:output.id,title:output.title,text:output.body,at:output.updatedAt,
      links:output.links,attachments:output.attachments,tasks:[origin],status:output.status === 'draft' ? '草稿' : '已提交'});
  }
  if(!version && (template ?? workspaceNoteTemplate(snapshot,[],false))==='briefing'){
    const covered=new Set([...chapters,...pending].flatMap(chapter=>chapter.tasks.map(task=>task.key)));
    for(const task of tasks.values()){
      if(covered.has(task.id))continue;
      const chapter=confirmedBriefing(snapshot,task);
      if(chapter)chapters.push(chapter);
    }
  }
  return {publications,version,chapters,pending};
}

export function projectTripSummary(note?:KnowledgeNote) {
  const plan=(note as ChatNote|undefined)?.projectTripPlan;
  if(!plan)return;
  const items=[...plan.days.flatMap(day=>day.items),...plan.ideas];
  return {title:plan.title,count:items.length,excerpt:items.slice(0,4).map(item=>item.title).join('、'),
    destination:plan.days.find(day=>day.items.length || note?.projectOutcome?.travel?.days.some(row=>row.dayId===day.id))?.id ?? 'ideas'};
}

export function projectGuideSummary(snapshot:Snapshot,note?:KnowledgeNote,template?:OutcomeNoteTemplate) {
  const {version,chapters,pending} = projectGuideData(snapshot,undefined,template);
  const first=chapters[0] && chapterView(note,version?.id,chapters[0]);
  return {title:version?.title || snapshot.project.name,chapterCount:chapters.length,pendingCount:pending.length,
    confirmedBriefingCount:chapters.filter(row=>row.confirmedBriefing).length,published:!!version,firstChapter:first?.title,excerpt:first ? resultExcerpt(first.text) : ''};
}
