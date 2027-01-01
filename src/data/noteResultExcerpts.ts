import {intentText} from './requestRouting';
import {formatNoteText,excerptSeparator,type NoteFormat} from './noteFormatting';
import {hashText} from './contentHash';
import {documentSpans,insertBlockText,lineAt,protectRange} from './documentText';
import {makeSelection,type KnowledgeNote} from './knowledgeNotes';
import {locateRevisionQuote,planNoteRangeEdit} from './noteRevision';
import {isCommentReceipt,projectNoteReceipts,type ReceiptAnchor} from './noteReceipts';
import {noteWorkGroups,receiptMaterial,workDocuments,type WorkText} from './projections/noteWork';
import type {Snapshot} from './types';

type Position={label:string;at:number;quote:string;section?:{name:string;start:number}};
export interface ResultPart {offset:number;text:string;position?:Position}
export interface ResultExcerpt {
  item:WorkText;
  parts:ResultPart[];
  format?:NoteFormat;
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

export const excerptHeading=(part:ResultPart)=>part.text.match(/^(#{1,6})\s+(.+)/);
export function excerptSection(parts:ResultPart[],index:number){
  const level=excerptHeading(parts[index])?.[1].length;
  if(!level)return [];
  let end=index+1;
  while(end<parts.length&&(excerptHeading(parts[end])?.[1].length??7)>level)end++;
  return parts.slice(index,end);
}
export function excerptRange(parts:ResultPart[],index:number,anchor?:number){
  const from=anchor===undefined?-1:parts.findIndex(p=>p.offset===anchor);
  return from===-1?[parts[index]]:parts.slice(Math.min(from,index),Math.max(from,index)+1);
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
  return new Map(rows.map(row=>[row.taskId,row.anchor]));
}

// Positions refer to the exact body in the picker. Ignore headings in code,
// local editor cards and lookalike paragraphs. Replacement is never implicit.
export function resultPositions(note:KnowledgeNote,anchor?:ReceiptAnchor){
  const {body}=note;
  const positions:Position[]=[{label:'笔记末尾',at:body.length,quote:''}];
  const headings=documentSpans(body).flatMap(span=>span.code||span.card?[]:
    [...body.slice(span.start,span.end).matchAll(/^ {0,3}#{1,6}[ \t]+(.+)$/gm)].map(m=>({title:m[1].trim(),at:span.start+m.index})));
  const titles=new Set<string>();
  for(const [i,h] of headings.entries()){
    const at=headings[i+1]?.at;
    const name=titles.has(h.title)?(i+1)+' · '+h.title:h.title;
    titles.add(h.title);
    const section={name:headingName(h.title),start:h.at};
    if(at===undefined)positions[0].section=section;
    else positions.push({label:'「'+name+'」末尾',at,quote:'',section});
  }
  const source=!anchor?.arrangement&&anchor?.selection;
  const at=source?locateRevisionQuote(body,source):undefined;
  if(source&&at!==undefined){
    const end=at+source.quote.length;
    try{protectRange(body,{start:at,end});}catch{return positions;}
    const line=lineAt(body,end).end;
    if(line<body.length)positions.push({label:'原段之后',at:line,quote:''});
    const first=body.slice(0,at).split('\n').length-1,last=first+source.quote.split('\n').length-1;
    if(!/!\[|attachment:|\x60quandeck|^\s*#{1,6}\s|\]\(/m.test(body.slice(lineAt(body,at).start,line))&&
      !note.todos?.some(todo=>todo.lineIndex>=first&&todo.lineIndex<=last))
      positions.push({label:'替换原选段',at,quote:source.quote});
  }
  return positions;
}

const headingName=(text:string)=>text.normalize('NFKC').replace(/^(?:第?[一二三四五六七八九十\d]+[章节、. )]+\s*)/u,'').replace(/\s+/g,'').toLowerCase();

// Only prefill the currently opened public reply. A heading can locate an
// addition, but never authorizes replacing a paragraph by itself.
export function resultProposal(body:string,title:string,parts:ResultPart[],positions:Position[]){
  const proposal=new Map<number,number>();
  const replace=positions.findIndex(p=>p.quote);
  const revise=replace>=0&&/(?:改写|重写|润色|替换|修订|优化|改成|更新|修改(?!的))/.test(intentText(title))&&
    !/(?:不改|保留|勿改|不替换|不要|不用|别改|只补|仅补)/.test(title);
  const heading=(p?:ResultPart)=>p?.text.match(/^#{1,6}\s+(.+)$/)?.[1];
  let destination=Math.max(0,positions.findIndex(p=>p.label==='原段之后')),canReplace=parts.length===1;
  for(const [i,part] of parts.entries()){
    const name=heading(part);
    if(name){
      const matches=positions.filter(p=>p.section?.name===headingName(name));
      const section=matches.length===1?matches[0]:undefined;
      destination=section?positions.indexOf(section):0;
      canReplace=!!section&&replace>=0&&section.section!.start<positions[replace].at&&positions[replace].at<section.at;
      if(section)continue;
    }
    if(body.includes(part.text))continue;
    const rewrite=revise&&canReplace&&(!parts[i+1]||heading(parts[i+1]))&&!/^[#>|~\x60]|^[-*+]\s|^\d+[.)、]/m.test(part.text);
    proposal.set(part.offset,rewrite?replace:destination);
    canReplace=false;
  }
  return proposal;
}

// Every position refers to the same original body. Review and commit use this
// one plan. Apply from right to left so a replacement never moves another cut.
export function planResultAppend(note:KnowledgeNote,projectId:string,cuts:ResultExcerpt[],anchors?:ReadonlyMap<string,ReceiptAnchor>){
  const known=new Set(note.projectWritebacks),keys=new Set<string>();
  const edits=new Map<number,Position & {text:string}>();
  for(const {item,parts,format='source'} of cuts){
    const version=hashText(JSON.stringify([item.id,item.document?hashText(item.text):undefined]));
    const positions=resultPositions(note,item.taskId?anchors?.get(item.taskId):undefined);
    for(const [i,{offset,text,position=positions[0]}] of parts.entries()){
      if(!text.trim())continue;
      const {at,quote,label}=position;
      if(!positions.some(p=>p.at===at&&p.quote===quote&&p.label===label))throw Error('写入位置已变化，请核对后重新选段。');
      const key=JSON.stringify(['excerpt',projectId,item.taskId,item.sourceId,version,offset,hashText(text)]);
      if(keys.has(key))continue;
      const written=formatNoteText(text,format);
      if(!written.trim())throw Error('所选段落没有可写入的文字。');
      if(known.has(key)&&(['source','body','text'] as const).some(mode=>{
        const value=formatNoteText(text,mode);
        return value.trim()&&note.body.includes(value);
      }))throw Error('所选内容已在笔记中，请取消勾选已合并的段落。');
      keys.add(key);
      const block=edits.get(at);
      if(!block)edits.set(at,{at,quote,label,text:written});
      else if(block.quote!==quote)throw Error('写入位置重叠，请换一个位置。');
      else{
        const previous=parts[i-1];
        const adjacent=previous&&(previous.position??positions[0]).at===at&&
          item.text.slice(previous.offset,offset).replace(/\r\n?/g,'\n')===previous.text+'\n';
        block.text+=excerptSeparator(previous?.text,text,adjacent)+written;
      }
    }
  }
  const changes=[...edits.values()].sort((a,b)=>a.at-b.at);
  let body=note.body,start=0,end=0;
  for(let i=changes.length-1;i>=0;i--){
    const {at,quote,text}=changes[i];
    if(quote){
      if(at+quote.length>changes[i+1]?.at)throw Error('原选段有重叠，请分开合并。');
      const change=planNoteRangeEdit(body,at,at+quote.length,text);
      if(change.ok===false)throw Error(change.message);
      body=change.body;start=at;end=change.end;
    }else{
      const next=insertBlockText(body,{start:at,end:at},text);
      body=at===body.length?next.body.trimEnd():next.body;
      start=body.indexOf(text,at);end=start+text.length;
    }
  }
  if(body===note.body)throw Error('所选内容已在笔记中。');
  if(body.length>50_000)throw Error('加入后笔记将超过 5 万字，请少选几段。');
  return {body,changes,added:makeSelection(body,start,end),keys:[...keys].filter(key=>!known.has(key))};
}
