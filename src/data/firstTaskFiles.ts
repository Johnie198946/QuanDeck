import {KNOWLEDGE_FILES,type KnowledgeNote} from './knowledgeNotes';
import {readKnowledge} from './knowledgeStore';
import {readOutputBlob} from './outputFiles';
import {verifiedNoteFiles,type TaskNoteFile} from './taskExcerpts';
import type {EvidenceFileReader} from './evidencePreflight';
import type {ProjectFileInput} from './projectStorage';

// The new project doesn't exist yet, so a normal copy-to-project command
// cannot run. Resolve ONLY owned file IDs, then use the existing atomic create.
export async function firstTaskFiles(selected:TaskNoteFile[],notes?:()=>KnowledgeNote[],read?:EvidenceFileReader){
  const library=notes?{schema:1 as const,notes:notes(),decisions:[]}:await readKnowledge();
  const result:ProjectFileInput[]=[];
  for(const {file} of verifiedNoteFiles(library,selected)){
    const data=read?Uint8Array.from(await read(KNOWLEDGE_FILES,file.id)).buffer:
      await (await readOutputBlob(KNOWLEDGE_FILES,file.id)).arrayBuffer();
    if(file.size!==data.byteLength)throw Error('笔记附件大小已变化，请重新选择。');
    if(file.sha256){
      const hash=await crypto.subtle.digest('SHA-256',data);
      if(Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('')!==file.sha256)
        throw Error('笔记附件内容已变化，请重新选择。');
    }
    result.push({name:file.name,type:file.type,bytes:data});
  }
  return result;
}
