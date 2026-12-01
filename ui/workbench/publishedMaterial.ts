import type { CollaborationArtifact } from '../../src/data/collaboration';
import type { Snapshot } from '../../src/data/types';
import type { PublishedAttachmentPreview } from '../../src/data/outputFiles';
import type { PresentedResult } from '../../src/data/resultPresentation';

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
