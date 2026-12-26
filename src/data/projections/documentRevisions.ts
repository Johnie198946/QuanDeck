import {clean,isLocalOnly} from '../chat/privacy';
import {documentSpans,readableDocument} from '../documentText';
import type {KnowledgeNote} from '../knowledgeNotes';
import {matchingNoteLines} from '../noteTodos';

export type DocumentLine={section:string;line:number;text:string};
type Version=Pick<KnowledgeNote,'title'|'body'>;

// The editor's undo groups can split a single review across several paragraphs.
// Save only positions in the existing append-only change log, never another draft.
export function reviewRange(note:KnowledgeNote,opened?:number,pending=false){
  const edits=note.changes??[];
  const through=edits.length;
  const checks=note.studio?.turns?.filter(t=>t.impact)??[];
  const latest=checks.at(-1)?.impact;
  if(!pending&&latest&&latest.revision===note.revision&&latest.through===through)return {from:latest.from,through};
  const done=checks.filter(t=>t.result&&!t.error&&!t.stopped).at(-1)?.impact;
  // An unsaved edit starts at the saved text if there is no earlier baseline.
  const start=done?.through??opened??(pending?through:undefined);
  if(start!==undefined&&Number.isSafeInteger(start)&&start>=0&&(start<through||pending&&start===through))return {from:start,through};
  const last=edits.at(-1);
  let from=through;
  while(last&&from>0){
    const item=edits[from-1];
    if(last.editVisit?item.editVisit!==last.editVisit:item.at!==last.at||item.editVisit)break;
    from--;
  }
  return {from,through};
}

// Reverse saved splices exactly. Reject mismatches rather than guessing a
// location or resurrecting a generated draft on a title or attachment change.
function previous(note:KnowledgeNote,from:number):Version|undefined{
  const edits=note.changes;
  const snapshot=note.studio?.generated??note.history.at(-1);
  if(!edits?.length)return snapshot;
  if(!Number.isSafeInteger(from)||from<0||from>edits.length)return;
  let {body,title}=note;
  for(let i=edits.length-1;i>=from;i--){
    const item=edits[i];
    if(item.field==='标题'){
      if(title!==item.after)return;
      title=item.before;
    }else if(item.field==='正文'){
      const at=item.offset;
      // Pre-offset notes have only a coarse change description.
      if(at===undefined)return snapshot;
      if(!Number.isSafeInteger(at)||at<0||at>body.length||!body.startsWith(item.after,at))return;
      body=body.slice(0,at)+item.before+body.slice(at+item.after.length);
    }
  }
  return {body,title};
}

export function reviewText(raw:string){
  const text=raw.replace(/!\[[^\]\n]*\]\([^\n)]*\)/g,'')
    .replace(/\[([^\]\n]*)\]\([^\n)]*\)/g,'$1')
    .replace(/(?:https?|file|data|blob|attachment):[^\s)<>，。；]+/gi,'')
    .replace(/[\u200b\ufeff]/g,'').replace(/^(?:\s*(?:#{1,6}|>|[-*+]|\d+[.)])\s+)+/,'')
    .replace(/(\*\*|__|~~)(.+?)\1/g,'$2')
    .replace(/(?<![\w*])([*_])([^\s*_][^*_\n]*?)\1(?![\w*])/g,'$2').replace(/\s+/g,' ').trim();
  return isLocalOnly(text)?'':clean(text);
}

// Keep editor line numbers even when a card occupies several readable rows.
// The serialized card, attachment IDs, code and link targets are not evidence.
function lines(body:string,texts:Map<string,string>){
  const rows:DocumentLine[]=[];
  let section='正文',line=1;
  for(const span of documentSpans(body)){
    const raw=body.slice(span.start,span.end);
    if(!span.code){
      const parts=(span.card?readableDocument(raw):raw).split('\n');
      for(const [i,part] of parts.entries()){
        let text=texts.get(part);
        if(text===undefined){text=reviewText(part);texts.set(part,text)}
        if(!text||/^\|?[\s|:-]+\|?$/.test(text))continue;
        if(/^\s*#{1,6}\s+/.test(part))section=text.slice(0,55);
        rows.push({section,line:span.card?line:line+i,text});
      }
    }
    line+=raw.split('\n').length-1;
  }
  return rows;
}

// Compare complete rows. Clip around the actual edit only for display, after
// matching quantities. Long, unchanged introductions must not mask a change.
export function excerptAt(text:string,offset:number,limit=156){
  if(text.length<=limit)return text;
  const start=Math.min(text.length-limit,Math.max(0,offset-46));
  return (start?'…':'')+text.slice(start,start+limit)+(start+limit<text.length?'…':'');
}
export function describeChange(before:string,after:string){
  let at=0;
  while(at<before.length&&before[at]===after[at])at++;
  return {before:excerptAt(before,at),after:excerptAt(after,at)};
}

export function documentRevisions(note:KnowledgeNote,from:number,draft?:Version){
  const shown=draft??note;
  // The same raw line in both revisions needs normalizing only once. Keep
  // this cache local so it never retains a note after the comparison.
  const texts=new Map<string,string>();
  const rows=lines(shown.body,texts);
  const old=draft&&from===(note.changes?.length??0)?note:previous(note,from);
  const changes:{section:string;before:string;after:string}[]=[];
  if(!old)return {rows,changes,compared:false};
  const prior=old.body===shown.body?rows:lines(old.body,texts);
  if(!prior.length&&!old.title?.trim())return {rows,changes,compared:false};
  const title=reviewText(shown.title),was=reviewText(old.title||'');
  if(was&&was!==title&&was!=='未命名')changes.push({section:'标题',before:was,after:title});
  const left=prior.map(r=>r.text),right=rows.map(r=>r.text);
  if(!prior.length||left.join(' ')===right.join(' ')||left.length!==right.length&&left.join('')===right.join(''))return {rows,changes,compared:!!prior.length};
  const matches=matchingNoteLines(left,right);
  let a=0,b=0;
  for(const [i,j] of [...matches,[left.length,right.length]]){
    // Retain separate changes in adjacent paragraphs and table rows.
    for(let k=0;k<Math.max(i-a,j-b);k++){
      const from=a+k<i?prior[a+k]:undefined,to=b+k<j?rows[b+k]:undefined;
      if(from?.text!==to?.text)changes.push({section:(to??from)!.section,before:from?.text??'',after:to?.text??''});
    }
    a=i+1;b=j+1;
  }
  return {rows,changes,compared:true};
}
