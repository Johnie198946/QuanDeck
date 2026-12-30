import {hashText} from './contentHash';
import {documentSpans,insertBlockText} from './documentText';
import type {KnowledgeNote} from './knowledgeNotes';
import {isCommentReceipt,projectNoteReceipts} from './noteReceipts';
import {noteWorkGroups,receiptMaterial,workDocuments,type WorkText} from './projections/noteWork';
import type {Snapshot} from './types';

export interface ResultPart {offset:number;text:string}
export interface ResultExcerpt {
  item:WorkText;
  parts:ResultPart[];
  // A drag selection belongs to the particular visible turn, including history.
  fromSelection?:boolean;
}

// The editor and the task runner have separate attachment namespaces. A label
// may be quoted, but a run-local link cannot become a note attachment.
const runLink=/!?\[([^\]\n]*)\]\(\s*(?!<?(?:https?:\/\/|mailto:|#))(?:<[^>\n]*>|[^\s)]+)(?:\s+["'][^\n]*?["'])?\s*\)/gi;
export function excerptMarkdown(text:string) {
  return text.replace(/\r\n?/g,'\n').trim()
    .replace(runLink,(_,label:string)=>/^(?:file:|[/\\]|\.\.?[/\\]|~[/\\]|[a-z]:[/\\])/i.test(label)?'文件':label)
    .trim();
}

// Offset, rather than a paragraph's wording, distinguishes repeated passages.
// Keep tables and fenced examples intact. Do not activate embedded editor cards.
export function resultParts(text:string):ResultPart[] {
  const parts:ResultPart[]=[];
  for(const span of documentSpans(text)){
    const raw=text.slice(span.start,span.end);
    if(span.card||span.unclosed||/^\s*(?:\x60{3,}|~{3,})quandeck\b/i.test(raw))continue;
    if(span.code){
      parts.push({offset:span.start,text:raw.replace(/\r\n?/g,'\n')});
      continue;
    }
    let start=0;
    function finish(end:number){
      const block=raw.slice(start,end);
      const value=excerptMarkdown(block);
      if(value&&block.replace(runLink,'').trim()&&!/^(?:---+|\*\*\*+|___+)$/.test(value)&&!value.includes('\x60quandeck-idea:'))
        parts.push({offset:span.start+start+block.search(/\S/),text:value});
      start=end;
    }
    for(const line of raw.matchAll(/^.+$/gm)){
      const at=line.index;
      if(!line[0].trim()){finish(at);continue;}
      const heading=/^#{1,6}\s/.test(line[0]);
      if(heading||/^(?:(?:[-*+]|\d+[.)])\s|\d+、)/.test(line[0])||/\n\r?\n$/.test(raw.slice(Math.max(0,at-3),at)))finish(at);
      if(heading)finish(at+line[0].length);
    }
    finish(raw.length);
  }
  return parts;
}

const stale='任务结果已更新，请重新选段。';

// Re-read origins before committing. For native documents, only the resolved
// run and path from the current project may be read, never caller-supplied paths.
export async function verifyResultExcerpts(
  note:KnowledgeNote,project:Snapshot|undefined,cuts:ResultExcerpt[],
  read:(document:NonNullable<WorkText['document']>)=>Promise<string>,
) {
  if(!project||project.project.deletedAt||note.archivedAt||!cuts.length)throw Error(stale);
  const anchors=projectNoteReceipts([project],[note]).get(note.id)??[];
  const rows=noteWorkGroups(note,[project],anchors).flatMap(group=>group.rows);
  for(const {item,parts,fromSelection} of cuts){
    const row=rows.find(r=>r.taskId===item.taskId);
    if(!row||item.noteId!==note.id||!parts.length)throw Error(stale);
    if(fromSelection){
      const receipt=anchors.flatMap(anchor=>anchor.receipts).find(r=>r.id===item.sourceId&&
        r.projectId===project.project.id&&r.taskId===row.taskId&&isCommentReceipt(r)&&!r.silent&&!r.replyTurn?.discarded);
      const current=receipt&&receiptMaterial(note,receipt,row.title);
      if(!current||current.id!==item.id||current.text!==item.text||item.document||parts.length!==1)throw Error(stale);
      const [{text,offset}]=parts;
      if(!Number.isSafeInteger(offset)||offset<0||!text||excerptMarkdown(text)!==text||
        documentSpans(text).some(span=>span.card||span.unclosed)||text.includes('\x60quandeck-idea:'))
        throw Error('请重新划选完整的文字。');
    }else{
      if(item.document){
        const file=workDocuments(row).find(f=>f.id===item.id)?.document;
        if(!file||file.path!==item.document.path||file.runId!==item.document.runId)throw Error(stale);
        if(await read(file)!==item.text)throw Error('原件已变化，请重新读取并选段。');
      }else if(!row.material||row.material.id!==item.id||row.material.text!==item.text)throw Error(stale);
      const allowed=new Map(resultParts(item.text).map(p=>[p.offset,p.text]));
      if(parts.some(p=>allowed.get(p.offset)!==p.text))throw Error(stale);
    }
  }
}

export function planResultAppend(note:KnowledgeNote,projectId:string,cuts:ResultExcerpt[]){
  const known=new Set(note.projectWritebacks);
  const keys=new Set<string>(),paragraphs:string[]=[];
  for(const {item,parts} of cuts){
    const version=hashText(JSON.stringify([item.id,item.document?hashText(item.text):undefined]));
    for(const {offset,text} of parts){
      if(!text.trim())continue;
      const key=JSON.stringify(['excerpt',projectId,item.taskId,item.sourceId,version,offset,hashText(text)]);
      if(keys.has(key)||known.has(key)&&note.body.includes(text))continue;
      keys.add(key);
      paragraphs.push(text);
    }
  }
  if(!paragraphs.length)throw Error('所选内容已在笔记中。');
  const end=note.body.length;
  const body=insertBlockText(note.body,{start:end,end},paragraphs.join('\n\n')).body.trimEnd();
  if(body.length>50_000)throw Error('加入后笔记将超过 5 万字，请少选几段。');
  // If a paragraph was manually removed, restore it without taking ownership
  // of the pre-existing marker when the user undoes this particular insertion.
  return {body,keys:[...keys].filter(key=>!known.has(key))};
}
