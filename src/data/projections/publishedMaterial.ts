import type { CollaborationArtifact } from '../collaboration';
import type { Snapshot, OutputAttachment } from '../types';
import type { IntegrationVersion } from '../resultIntegration';
import type { PublishedAttachmentPreview } from '../outputFiles';
import type { PresentedResult } from '../resultPresentation';

type PublishedSlot = NonNullable<IntegrationVersion['deliveryPublication']>['items'][number];

export function publishedSlotFile(version:IntegrationVersion, item:PublishedSlot|undefined, artifact:CollaborationArtifact|undefined) {
  const receipt=item?.receipt;
  if (receipt?.kind!=='file' || !receipt.attachmentId || !receipt.fileName || !artifact?.outputId || artifact.id!==item?.artifactId) return;
  const file:OutputAttachment={id:receipt.attachmentId,name:receipt.fileName,size:receipt.bytes,
    type:artifact.attachments?.find(file=>file.id===receipt.attachmentId)?.type ?? 'application/octet-stream'};
  const preview:PublishedAttachmentPreview={reference:{versionId:version.id,artifactId:artifact.id,slotId:item.slotId},contentHash:receipt.contentHash};
  return {outputId:artifact.outputId,file,preview};
}

/** A receipt belongs to a specific artifact hash in a published project version. */
export function publishedArtifactFiles(snapshot:Snapshot,artifact:CollaborationArtifact,slotId?:string) {
  const pins:Record<string,PublishedAttachmentPreview>={};
  for(const version of [...(snapshot.integration?.versions??[])].reverse()) {
    if(!version.sourcePins.some(pin=>pin.artifactId===artifact.id && pin.artifactHash===artifact.hash && pin.taskKey===artifact.key))continue;
    for(const item of version.deliveryPublication?.items??[]) {
      const receipt=item.receipt;
      if(item.artifactId!==artifact.id || slotId && item.slotId!==slotId || receipt?.kind!=='file' || !receipt.attachmentId)continue;
      if(!pins[receipt.attachmentId])pins[receipt.attachmentId]={
        reference:{versionId:version.id,artifactId:artifact.id,slotId:item.slotId},contentHash:receipt.contentHash,
      };
    }
  }
  return pins;
}
export function publishedMaterials(snapshot:Snapshot,entry:PresentedResult,slotId:string) {
  if(!entry.record.artifactId || !entry.record.attachments?.length)return;
  const artifact=snapshot.collaboration?.artifacts.find(a=>a.id===entry.record.artifactId && a.outputId===entry.record.outputId);
  if(!artifact)return;
  const all=publishedArtifactFiles(snapshot,artifact,slotId),pins:Record<string,PublishedAttachmentPreview>={};
  for(const file of entry.record.attachments)if(all[file.id])pins[file.id]=all[file.id];
  return Object.keys(pins).length?pins:undefined;
}
