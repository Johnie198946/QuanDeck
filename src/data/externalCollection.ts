import {hasSecret} from './chat/privacy';
import {documentSpans} from './documentText';
import {makeSelection, updateNote, type KnowledgeLibrary, type KnowledgeNote} from './knowledgeNotes';
import {mutateKnowledge} from './knowledgeStore';
import {markdownRows, pastedMarkdown, pastedShare, tsvRows, withPastedImages} from './notePaste';
import {publicImageLink} from './publicImageLink';
import {collectTripOriginal, newStudio} from './studioStore';
import {materialNote} from './taskExcerpts';
import {scopeKey} from './workNote';
import {readPaper, stampPaper} from './workPaper';

export const tripDestination = (note:KnowledgeNote) =>
  note.studio ? note.studio.kind==='travel' : !!note.projectTripPlan;

// The picker never fetches a page. Only an explicit choice can turn a
// standalone public address into the same preview card as an editor paste.
export function externalShare(text:string) {
  if (!/^https:\/\/[^\s<>]+$/iu.test(text) || hasSecret(text)) return;
  const link = pastedShare(text);
  if (link && publicImageLink(text) === link.url) return link;
}

function literal(text:string) {
  // Escape Markdown controls, not URL path separators, query strings or
  // fragments. Escapes inside an autolink change its actual destination.
  return text.replace(/https?:\/\/(?:[^\s<>"'\\[\]|\x60]|\[[\p{L}\p{N}_.:-]*\])+|[\\\x60*~[\]<>|]|(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])|&(?=#?\w+;)/giu,
    part => part.length===1 ? '\\'+part : part)
    .replace(/^([ \t]*)(#{1,6}(?=\s|$)|[-+](?=\s|$)|-{2,}\s*$|=+\s*$)/gm,'$1\\$2')
    .replace(/^([ \t]*\d+)([.)])(?=\s)/gm,'$1\\$2');
}

export function externalMarkdown(text:string, preview=false) {
  const link = preview && externalShare(text);
  if (link) return pastedMarkdown([link],[])[0];
  const normalized = text.replace(/\r\n?/g,'\n');
  let cells = 0;
  function tableMarkdown(table:string[][]) {
    const width=table.reduce((n,row)=>Math.max(n,row.length),0);
    cells+=width*table.length;
    if(cells>10000)throw Error('表格较大，请分段收藏。');
    const lines=table.map(row=>'| '+Array.from({length:width},(_,i)=>
      literal((row[i]??'').replace(/\n/g,'\u2028'))).join(' | ')+' |');
    lines.splice(1,0,'| '+Array(width).fill('---').join(' | ')+' |');
    return lines.join('\n');
  }
  const rows = tsvRows(normalized);
  if (!rows) {
    const markdown = markdownRows(normalized);
    return markdown ? tableMarkdown(markdown) : literal(normalized);
  }
  // Worksheet copies can start with a caption or contain separate tables.
  // Keep quoted line breaks in their cell. Pad short rows within a table.
  const parts:string[] = [];
  let first = 0;
  while (first < rows.length) {
    let end = first;
    if (rows[first].length===1) {
      while (end<rows.length && rows[end].length===1) end++;
      const prose=rows.slice(first,end).map(row=>row[0]).join('\n').replace(/^\n+|\n+$/g,'');
      if(prose.trim())parts.push(literal(prose));
    } else {
      while (end<rows.length && (rows[end].length>1 || rows[end][0])) end++;
      parts.push(tableMarkdown(rows.slice(first,end)));
    }
    first=end;
  }
  return parts.join('\n\n');
}

// A retry can append to a newer body. It cannot silently switch the
// destination from a personal note to a project, or from text to a trip.
export function collectionDestination(library:KnowledgeLibrary, selected:KnowledgeNote) {
  const note = library.notes.find(n=>n.id===selected.id);
  if (!note || !materialNote(note) || library.deletedNoteIds?.includes(selected.id))
    throw Error('目标笔记已移除或归档，请重新选择。');
  if (tripDestination(note)!==tripDestination(selected) ||
      scopeKey(note.studio?.work?.owner)!==scopeKey(selected.studio?.work?.owner))
    throw Error('笔记类型或所属项目已变更，请重新选择。');
  return note;
}

export async function saveExternalCollection(seed:KnowledgeNote, create:boolean,
  {text,file,preview}:{text:string;file?:File;preview?:boolean}) {
  if (!file && !text.trim()) throw Error('没有可收藏的内容。');
  if (!create && tripDestination(seed)) {
    const share = !file && !hasSecret(text) && pastedShare(text);
    const note = await collectTripOriginal(seed.id,
      {body:text,file,url:share ? publicImageLink(share.url) : undefined},
      library=>collectionDestination(library,seed));
    return {note,selection:undefined};
  }
  return withPastedImages(file ? [file] : [],async files=>{
    const excerpt = files.length ? pastedMarkdown([], [{...files[0],name:'收藏图片'}])[0] : externalMarkdown(text,preview);
    const at = new Date().toISOString();
    const saved = await mutateKnowledge(library=>{
      if (create && (library.deletedNoteIds?.includes(seed.id)||library.notes.some(n=>n.id===seed.id)))
        throw Error('笔记状态已有变化，请重新新建。');
      const note = create ? seed : collectionDestination(library,seed);
      if (documentSpans(note.body).at(-1)?.unclosed)
        throw Error('这篇笔记末尾的代码块尚未闭合，请先补全或选择其他笔记。');
      const body = (note.body ? note.body+'\n\n' : '') + excerpt;
      if (body.length>49_000) throw Error('这篇笔记的正文已接近长度上限，请选择其他笔记。');
      const title = !create ? note.title : file ? '收藏图片' : Array.from(text.trim().split('\n')[0]).slice(0,40).join('');
      const attachments = [...note.attachments,...files.map(f=>({...f,inline:true}))];
      const updated = updateNote(note,{title,body,attachments},at);
      updated.deferStoryAnalysis = true;
      if (create) {
        updated.studio = {...newStudio(text||title,false),fromExisting:true,manual:true,work:{refs:[]}};
      }
      if (updated.studio) updated.studio.manual = true;
      const info = updated.studio?.work;
      // Read with the source revision so unaffected paragraphs keep their IDs.
      if (info) stampPaper(info,readPaper({...updated,revision:note.revision}),updated.revision);
      if (create) library.notes.unshift(updated);
      else library.notes[library.notes.indexOf(note)] = updated;
    },seed.id);
    const note = saved.notes.find(n=>n.id===seed.id)!;
    return {note,selection:makeSelection(note.body,note.body.length-excerpt.length,note.body.length)};
  });
}
