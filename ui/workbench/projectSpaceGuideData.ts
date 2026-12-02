import type { KnowledgeNote } from '../../src/data/knowledgeNotes';
import { chapterView } from './projectGuideEdits';
import { businessTasks } from '../../src/data/businessTasks';
import { taskKey } from '../../src/data/collaboration';
import type { PublishedAttachmentPreview } from '../../src/data/outputFiles';
import { listIntegrationSources, type IntegrationVersion } from '../../src/data/resultIntegration';
import { resultExcerpt } from '../../src/data/resultExcerpt';
import type { ResultRecord } from '../../src/data/results';
import type { Snapshot } from '../../src/data/types';

type SourceTask = {key: string; id: string; itemId?: string; title: string; archived: boolean};
export interface GuideChapter extends ResultRecord {
  tasks: SourceTask[];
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
    const receipt = item?.receipt;
    const artifact = item?.artifactId ? artifacts.get(item.artifactId) : undefined;
    const chapter: GuideChapter = {
      id:section.id,title:section.title,text:section.body,at:version.at,tasks:[...tasks.values()],
    };
    if (receipt?.kind === 'file' && receipt.attachmentId && receipt.fileName && artifact?.outputId) {
      chapter.outputId = artifact.outputId;
      chapter.attachments = [{id:receipt.attachmentId,name:receipt.fileName,size:receipt.bytes,
        type:artifact.attachments?.find(file => file.id === receipt.attachmentId)?.type ?? 'application/octet-stream'}];
      chapter.publishedAttachment = {reference:{versionId:version.id,artifactId:artifact.id,slotId:section.id},contentHash:receipt.contentHash};
    }
    return chapter;
  });
}

/** Only reviewed, current artifacts or an immutable published version enter the report. */
export function projectGuideData(snapshot: Snapshot, versionId?: string) {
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
  return {publications,version,chapters,pending};
}

export function projectGuideSummary(snapshot:Snapshot,note?:KnowledgeNote) {
  const {version,chapters,pending} = projectGuideData(snapshot);
  const first=chapters[0] && chapterView(note,version?.id,chapters[0]);
  return {title:version?.title || snapshot.project.name,chapterCount:chapters.length,pendingCount:pending.length,
    published:!!version,firstChapter:first?.title,excerpt:first ? resultExcerpt(first.text) : ''};
}
