import {KNOWLEDGE_FILES} from './knowledgeNotes';
import {saveOutputFile} from './outputFiles';
import type {OutputAttachment} from './types';

/** Stage all images before their owner is saved. An interrupted write may leave the shared first image. */
export async function saveNoteArtworkFiles(files:File[]):Promise<OutputAttachment[]> {
  const saved:OutputAttachment[]=[];
  try {
    for(const file of files)saved.push(await saveOutputFile(KNOWLEDGE_FILES,file,true));
    return saved;
  } catch (error) {
    await queueUnownedNoteFiles(saved.map(file=>file.id));
    throw error;
  }
}

// Files are content-addressed and may be shared across notes and concurrent confirmations.
// Queue abandoned writes for the existing ownership-aware cleanup instead of unlinking them.
export async function queueUnownedNoteFiles(ids:string[]):Promise<void> {
  if(!ids.length)return;
  const {readKnowledge,mutateKnowledge}=await import('./knowledgeStore');
  const {usedKnowledgeFiles}=await import('./deleteKnowledgeNote');
  const retained=usedKnowledgeFiles(await readKnowledge());
  if(ids.every(id=>retained.has(id)))return;
  await mutateKnowledge(library=>{
    const inUse=usedKnowledgeFiles(library);
    const abandoned=ids.filter(id=>!inUse.has(id));
    if(abandoned.length)library.orphanedNoteFiles=[...new Set([...(library.orphanedNoteFiles??[]),...abandoned])];
  });
}
