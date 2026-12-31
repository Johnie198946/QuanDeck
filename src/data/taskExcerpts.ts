import type {OutputAttachment} from './types';
import {validateTaskAttachments} from './taskAttachments';
import {hashText} from './contentHash';
import {notePages,pageLabel,pageAllowed,type NotePage} from './notePages';
import {readableDocument} from './documentText';
import type {KnowledgeLibrary,KnowledgeNote} from './knowledgeNotes';
import {isAnalysisNoteId} from './projectAnalysisIdentity';
import {scopeKey} from './workNote';
import {maskedExcerpt,type PreparedMaterials,type PreparationExcerpt} from './taskPreparation';

export function pageExcerpt(page:NotePage,number:number):PreparationExcerpt|undefined{
  if(page.hidden||!pageAllowed(page))return;
  const text=readableDocument(page.body).trim();
  if(!text)return;
  const source=pageLabel(number)+' · '+page.title;
  return {key:hashText(JSON.stringify(['page',page.id,page.version,source,text])),source,text};
}

// Excerpts are snapshots of visible text. No conversation, neighbouring
// paragraph, todo metadata or attachment is included implicitly.
export function preparationChoices(note:KnowledgeNote){
  const items:PreparationExcerpt[]=[];
  const keys=new Set<string>();
  function add(id:string,source:string,value:string){
    const text=value.trim();
    if(!text||/^(?:---+|\*\*\*+)$/.test(text))return;
    const key=hashText(JSON.stringify([id,source,text]));
    if(keys.has(key))return;
    keys.add(key);items.push({key,source,text});
  }
  // A pasted paragraph often follows a reminder without an empty line.
  // Preserve line numbers before converting structured cards to visible text.
  const reminders=new Set(note.todos?.map(t=>t.lineIndex));
  const lines=note.body.replace(/\r\n/g,'\n').split('\n');
  const todoText=new Set([...reminders].map(i=>lines[i]?.trim()));
  const body=lines.map((line,i)=>reminders.has(i)?'\n\n'+line+'\n\n':line).join('\n');
  const text=readableDocument(body).replace(/^(#{1,6} .+)$/gmu,'\n$1\n');
  let chapter='body';
  const titles=new Map<string,number>();
  for(const part of text.split(/\n[ \t]*\n+/u)){
    const heading=part.trim();
    if(todoText.has(heading)){add('todo','待办',heading);continue}
    if(/^#{1,6} /u.test(heading)){
      const count=(titles.get(heading)??0)+1;
      titles.set(heading,count);
      chapter=JSON.stringify([heading,count]);
    }
    if(part.length>600)for(const line of part.split('\n'))add(chapter,'正文',line);
    else add(chapter,'正文',part);
  }
  for(const [i,page] of notePages(note).entries()){
    const excerpt=pageExcerpt(page,i+1);
    if(excerpt)items.push(excerpt);
  }
  for(const clip of note.studio?.clips??[])add(clip.id,'素材 · '+clip.title,[clip.body,clip.url].filter(Boolean).join('\n'));
  for(const ref of note.studio?.work?.refs??[])add(ref.key,'参考 · '+ref.label,ref.text);
  return items;
}

// Only an explicit heading opens a group. Quotes, clips and project references
// cannot become part of it just because they follow the last paragraph.
export function preparationSections(items:PreparationExcerpt[]){
  const sections:{key:string;level:number;title:string;rows:PreparationExcerpt[]}[]=[];
  const path:typeof sections=[];
  for(const item of items){
    if(item.source!=='正文')continue;
    const heading=/^(#{1,6})\s+(.+)$/u.exec(item.text);
    if(heading){
      const level=heading[1].length;
      while(path.length&&path.at(-1)!.level>=level)path.pop();
      const group={key:item.key,level,title:heading[2].replace(/\*\*/gu,''),rows:[]};
      sections.push(group);path.push(group);
    }
    for(const section of path)section.rows.push(item);
  }
  return sections;
}

// Use the same library boundary as 帮你记. In particular the private project
// analysis and setup records must never appear as searchable personal notes.
export function materialNote(note:KnowledgeNote){
  return !note.archivedAt&&!isAnalysisNoteId(note.id)&&!('specProjectId' in note);
}
export function materialNotes(library:KnowledgeLibrary,projectId?:string){
  const deleted=new Set(library.deletedNoteIds);
  const rank=(n:KnowledgeNote)=>Number(!!projectId&&n.studio?.work?.owner?.project===projectId);
  return library.notes.filter(note=>materialNote(note)&&!deleted.has(note.id))
    .sort((a,b)=>rank(b)-rank(a)||b.updatedAt.localeCompare(a.updatedAt));
}

export function attributedChoices(note:KnowledgeNote){
  const origin={id:note.id,title:note.title.trim()||'未命名笔记',revision:note.revision,scope:scopeKey(note.studio?.work?.owner)};
  // Markdown attachment handles aren't evidence. Originals can be selected
  // independently and are copied only after explicit confirmation.
  return preparationChoices(note).flatMap(row=>{
    const text=row.text.replace(/!?\[[^\]\n]*\]\(\s*<?(?:attachment:|blob:|data:)[^)\n]*\)/giu,'').trim();
    return text?[{...row,text,key:hashText(JSON.stringify([note.id,row.key])),note:origin}]:[];
  });
}

export function changedExcerpts(library:KnowledgeLibrary,value:PreparedMaterials){
  const ids=new Set(value.excerpts.flatMap(v=>v.note?[v.note.id]:[]));
  if(!ids.size)return [];
  const choices=new Map(materialNotes(library).filter(note=>ids.has(note.id)).flatMap(note=>attributedChoices(note).map(row=>[row.key,row] as const)));
  return value.excerpts.filter(row=>{
    if(!row.note)return false;
    const raw=choices.get(row.key);
    const live=raw&&row.masked?maskedExcerpt(raw):raw;
    return !live||live.text!==row.text||live.source!==row.source||live.note.title!==row.note.title||
      live.note.revision!==row.note.revision||live.note.scope!==row.note.scope;
  });
}

export function verifyMaterialNotes(value:PreparedMaterials,library:KnowledgeLibrary){
  if(changedExcerpts(library,value).length)throw Error('笔记或归属已变化，请移除标记的摘录后重新选择。');
}

export type TaskNoteFile={noteId:string;revision:number;scope:string;file:OutputAttachment};
export function selectNoteFile(note:KnowledgeNote,file:OutputAttachment):TaskNoteFile{
  return {noteId:note.id,revision:note.revision,scope:scopeKey(note.studio?.work?.owner),file};
}

export function verifiedNoteFiles(library:KnowledgeLibrary,selected:TaskNoteFile[]){
  const notes=new Map(materialNotes(library).map(note=>[note.id,note]));
  const seen=new Set<string>();
  return selected.map(row=>{
    const note=notes.get(row?.noteId);
    const file=note?.attachments.find(f=>f.id===row.file?.id);
    const key=JSON.stringify([row?.noteId,row?.file?.id]);
    if(!note||!file||seen.has(key)||note.revision!==row.revision||scopeKey(note.studio?.work?.owner)!==row.scope||
      file.name!==row.file.name||file.type!==row.file.type||file.size!==row.file.size||file.sha256!==row.file.sha256)
      throw Error('笔记附件或归属已变化，请移除后重新选择。');
    seen.add(key);
    const [original]=validateTaskAttachments([file]);
    return selectNoteFile(note,original);
  });
}
