import type {KnowledgeNote} from './knowledgeNotes';
import type {WorkLink} from './workNote';
import {readPaper} from './workPaper';
import {publicImageLink} from './publicImageLink';

// Export and subsequent drafts use precisely the same source order. Ignore
// the transcript, unused suggestions and blocks deleted by the writer.
export function workCitations(note:KnowledgeNote,{blocks,adopted}=readPaper(note)){
 const turns=note.studio?.turns||[];
 const sources:WorkLink[]=[],numbering=new Map<string,number[]>(),current=new Set(blocks.map(b=>b.id));
 const add=(link:WorkLink)=>{
   const url=publicImageLink(link.url);
   if(!url)return 0;
   const i=sources.findIndex(s=>s.url===url);
   return i<0?sources.push({...link,url}):i+1;
 };
 // A derived draft initially holds its parent's formatted body, until the
 // first edition is adopted. There is no need to copy any conversation.
 const inherited=note.studio?.work?.sourceNote;
 if(inherited?.links?.length&&!note.studio?.work?.edition&&note.revision===1){
   const ids=inherited.links.map(add);
   for(const b of blocks)numbering.set(b.id,ids);
 }
 for(const t of turns){
   const linked=adopted[t.id]?.filter(id=>current.has(id))||[];
   if(!linked.length||t.work?.action==='review')continue;
   const ids=t.result?.work?.links.map(add)||[];
   if(ids.length)for(const id of linked)numbering.set(id,ids);
 }
 for(const block of blocks){
   const cited=block.sources||block.card?.design?.references;
   if(cited?.length)numbering.set(block.id,cited.map(add));
 }
 return {sources,numbering};
}

export function sourceSnapshot(note:KnowledgeNote){
 const {sources}=workCitations(note);
 let bytes=0;
 const links:WorkLink[]=[];
 for(const {title,url} of sources.slice(0,16)){
   const label=(title||url).slice(0,75);
   bytes+=label.length+url.length+12;
   if(bytes>2600)break;
   links.push({title:label,url});
 }
 return {id:note.id,revision:note.revision,title:note.title,...links.length&&{links}};
}
