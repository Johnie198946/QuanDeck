import {createKnowledgeFileReader} from './knowledge-attachment-text.mjs';

// Metadata comes from the authoritative project snapshot and its current filings.
// Never resolve a path or a file identifier supplied by a response or renderer.
export async function readOutcomeMaterials(groups,readBytes,signal){
  const readers=new Map(),results=[];
  const seen=new Set();
  let remaining=36000,opened=0;
  const size=groups.reduce((sum,item)=>sum+item.files.length,0);
  const allocation=Math.max(900,Math.min(7000,Math.floor(remaining/Math.max(1,size))));
  for(const {sourceId,knowledge,files} of groups){
    if(!readers.has(knowledge))readers.set(knowledge,createKnowledgeFileReader({readBytes:id=>readBytes(knowledge,id)}));
    for(const file of files){
      signal?.throwIfAborted();
      const key=JSON.stringify([sourceId,knowledge,file.id]);
      if(seen.has(key))continue;
      seen.add(key);
      const item={sourceId,name:file.name.slice(0,180)};
      if(!remaining||opened>=36){
        results.push({...item,status:'not-read'});
        continue;
      }
      opened++;
      const read=await readers.get(knowledge).read(file);
      const raw=read.text?.replaceAll('\0','').trim();
      if(!raw){results.push({...item,status:read.status||'empty'});continue;}
      const text=raw.slice(0,Math.min(remaining,allocation));
      remaining-=text.length;
      results.push({...item,status:raw.length>text.length?'partial':read.status,text});
    }
  }
  return results;
}
