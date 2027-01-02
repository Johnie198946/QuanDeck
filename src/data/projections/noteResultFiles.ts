
import {localFile,markdownFileReferences,projectFilePath} from '../projectFilePath';
import {hashText} from '../contentHash';
import {parallelView,type ParallelSource} from '../parallelTask';
import {retainedSource} from '../parallelMemory';
import {relayReplyRound} from '../relayRound';
import type {Snapshot} from '../types';
import type {NoteReceipt} from '../noteReceipts';

export interface WorkDocument {name:string;path:string;runId:string;member?:string}
export const documentKey=(file:WorkDocument)=>hashText(JSON.stringify([file.runId,file.path]));
const supported=/\.(?:html?|md|txt|pdf|docx|xlsx|pptx|csv|svg|png|jpe?g|gif|webp|zip)$/i;
export function fileIdentity(path:string){
  let local=path.replace(/^file:\/\/(?:localhost)?\//i,'/');
  try{local=decodeURIComponent(local)}catch{/* keep the original name */}
  return local.replace(/\\/g,'/');
}
const raster=/\.(?:png|jpe?g|gif|webp)$/iu;
function links(text:string,runId:string,illustrations=false):WorkDocument[]{
  const result:WorkDocument[]=[];
  for(const {label,address,image} of markdownFileReferences(text,true)){
    // Raster illustrations already render in the body. SVG also offers an
    // explicit import into the note's graphics drawer.
    if(!localFile(address)||!supported.test(address))continue;
    if(illustrations?!image||!raster.test(address):image&&!/\.svg$/i.test(address))continue;
    const filename=fileIdentity(address).split('/').at(-1)!;
    const name=label&&!label.includes('/')&&!label.includes('\\')?label:filename;
    result.push({name,path:address,runId});
  }
  return result;
}

// Inline illustrations belong to the visible reply, not the attachment tray.
// Reuse its run only on the unedited, public turn. Never infer file authority
// from the task, previous turns, hand edits or an external image address.
export function resultPictures(files:WorkDocument[]=[],text='',runId?:string){
  const inline=runId&&text.includes('![')?links(text,runId,true):[];
  const pictures=new Map<string,WorkDocument>();
  for(const file of [...files,...inline]){
    const path=fileIdentity(file.path);
    if(!file.runId||!raster.test(path)||!localFile(path)||path.split('/').includes('..')||path.includes('\0'))continue;
    if(!pictures.has(path))pictures.set(path,file);
  }
  return [...pictures.values()];
}

function sameSource(a:ParallelSource,b:ParallelSource){
  return a.sessionId===b.sessionId&&a.memberId===b.memberId&&a.runId===b.runId&&a.roundId===b.roundId&&a.hash===b.hash;
}

function memberFiles(parts:string[],runId:string,member:string,directory?:string):WorkDocument[]{
  if(!directory)return [];
  const root=fileIdentity(directory).replace(/\/+$/u,'')+'/';
  // A partial decision only publishes links wholly contained in one kept
  // range. Adjacent snippets must never be joined to form a new path.
  return parts.flatMap(part=>links(part,runId)).flatMap(file=>{
    const target=fileIdentity(file.path);
    if(target.split('/').includes('..')||target.includes('\0'))return [];
    if(target.startsWith(root))return [{...file,member}];
    const relative=projectFilePath(target);
    return relative?[{...file,path:root+relative,member}]:[];
  });
}

// The coordinator runs in its own directory. Resolve only public file links
// pinned by this exact merge. Native realpath and size checks stay mandatory.
function mergedFiles(snapshot:Snapshot,row:NoteReceipt,runId:string){
  const task=snapshot.tasks[row.taskId],ref=row.replyTurn;
  const view=task?.parallel?.merge&&parallelView(snapshot,task);
  const owner=view?.merge,rt=owner?.runtime,merge=view?.group.merge;
  if(!view||!owner||!merge||!rt||!ref||ref.sessionId!==owner.id||rt.runId!==runId||
    !owner.rounds.some(r=>r.id===ref.roundId&&r.reply===row.text))return;
  const master=task.routing?.master;
  if(master&&(master.sessionId!==owner.id||master.groupId!==view.group.id||master.phase!=='delivery'||!master.delivered))return;
  const first=master?.delivered??rt.publicReplyIds?.[0]??owner.rounds[0]?.id;
  if(ref.roundId!==first&&!rt.publicReplyIds?.includes(ref.roundId)&&ref.roundId!==rt.confirmedReplyId&&
    relayReplyRound(owner)?.id!==ref.roundId)return;
  const published=view.rows.flatMap(({member,session,source,round,name})=>{
    if(!master&&!view.group.reviews){
      if(!source||!round||!merge.sources.some(pin=>sameSource(pin,source)))return [];
      return memberFiles([round.reply],source.runId,name,session?.runtime?.taskWorkspace?.directory);
    }
    return (view.group.reviews??[]).flatMap(review=>review.assessments.flatMap(assessment=>{
      const pin=assessment.source;
      if(pin.memberId!==member.id||assessment.verdict==='reject'||!merge.sources.some(s=>sameSource(pin,s)))return [];
      try{
        const {session:approved,parts}=retainedSource(snapshot,task.id,view.group,assessment);
        const agent=snapshot.agents.find(a=>a.id===approved.agentId)?.name||approved.agentId;
        return memberFiles(parts,pin.runId,agent,approved.runtime?.taskWorkspace?.directory);
      }catch{return []} // A stale source cannot invalidate the other independent deliveries.
    }));
  });
  return {published,first:ref.roundId===first};
}

export function noteResultFiles(snapshot:Snapshot,row:NoteReceipt):WorkDocument[]{
  const runId=row.replyTurn?.runId??row.entry?.runId;
  if(!runId||row.projectId!==snapshot.project.id||row.replyTurn?.discarded||row.silent)return [];
  const merged=mergedFiles(snapshot,row,runId);
  const files=new Map<string,WorkDocument>();
  for(const file of links(row.entry?.record.text??row.text,runId)){
    const key=fileIdentity(file.path);
    const matches=merged?.published.filter(f=>fileIdentity(f.path)===key);
    const pinned=matches?.length===1?matches[0]:undefined;
    files.set(key,pinned?{...pinned,name:file.name}:file);
  }
  // A merge can summarize the decks without repeating their links. Keep the
  // original files on that turn, never present them as new follow-up output.
  if(merged?.first)for(const file of merged.published){
    const key=fileIdentity(file.path);
    if(!files.has(key)&&/\.(?:pptx|svg|pdf|html?|zip)$/i.test(key))files.set(key,file);
  }
  return [...files.values()];
}

// Remove only the standalone lists that have already become file buttons.
// Leave paragraphs, code, tables and the exact source used for edits intact.
export function withoutFileLists(body:string,files?:WorkDocument[]){
  if(!files?.length||!body.includes(']('))return body;
  const shown=new Set(files.map(f=>fileIdentity(f.path)));
  let fence='';
  return body.split('\n').filter(line=>{
    const code=line.match(/^ {0,3}(\x60{3,}|~{3,})/u);
    if(code){
      if(!fence)fence=code[1];
      else if(code[1].startsWith(fence))fence='';
      return true;
    }
    if(fence||!line.includes('](')||/^\s*\||^(?: {4}|\t)/u.test(line))return true;
    const rest=line.replace(/!?\[[^\]\n]*\]\(\s*(?:<([^>\n]+)>|([^()\n]+?))\s*\)/gu,
      (raw,quoted:string|undefined,path:string)=>shown.has(fileIdentity(quoted??path))?'':raw);
    return rest===line||!/^[\s*·•、，,。|—\-]*$/u.test(rest);
  }).join('\n').trim();
}
