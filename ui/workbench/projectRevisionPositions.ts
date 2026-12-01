import type { KnowledgeNote, NoteChange } from '../../src/data/knowledgeNotes';
import { noteChanges } from '../../src/data/knowledgeNotes';
import { matchingNoteLines } from '../../src/data/noteTodos';
import { hashText } from '../../src/data/contentHash';
import { readingChangeRanges, type ChangedRange } from './readingChangeRanges';

type Offset = { start: number; end: number };
type Run = { old: number; next: number; length: number };
type IndexedNote = KnowledgeNote & { analysisEditPositions?: {
  schema?: 2;
  bodyHash: string;
  marks: { index: number; ranges: ChangedRange[] }[];
}};

function lineOffsets(lines: string[]) {
  const starts = [0];
  for (const line of lines) starts.push(starts[starts.length-1] + line.length + 1);
  return starts;
}
function lineOf(starts: number[], offset: number) {
  let lower=0, upper=starts.length-1;
  while(lower<upper){const mid=Math.ceil((upper+lower)/2);if(starts[mid]<=offset)lower=mid;else upper=mid-1;}
  return lower;
}
// Equal repeated text can have multiple equally valid alignments. Keep a
// location only when scanning the two saved versions from either end agrees.
function reverseMatches(before:string[],after:string[]) {
  const byCurrent=new Map<number,number>();
  for(const [left,right] of matchingNoteLines([...before].reverse(),[...after].reverse()))
    byCurrent.set(after.length-1-right,before.length-1-left);
  return byCurrent;
}
function absoluteRuns(before: string, after: string, oldStart: number, nextStart: number) {
  const old=Array.from(before), next=Array.from(after);
  const offsets=(chars:string[])=>{const out=[0];for(const ch of chars)out.push(out[out.length-1]+ch.length);return out;};
  const a=offsets(old), b=offsets(next);
  const forward=new Map(matchingNoteLines(old,next).map(([left,right])=>[right,left]));
  const reverse=reverseMatches(old,next);
  const unchanged: Run[]=[];
  const added: Offset[]=[];
  for(let j=0;j<next.length;j++){
    const i=forward.get(j), alternative=reverse.get(j);
    if(i!==alternative)continue;
    const dest=nextStart+b[j],length=next[j].length;
    if(i===undefined){
      const prior=added[added.length-1];
      if(prior?.end===dest)prior.end+=length;
      else added.push({start:dest,end:dest+length});
    } else {
      const start=oldStart+a[i], prior=unchanged[unchanged.length-1];
      if(prior && prior.old+prior.length===start && prior.next+prior.length===dest)prior.length+=length;
      else unchanged.push({old:start,next:dest,length});
    }
  }
  return {unchanged,added};
}
function visibleRanges(body:string,starts:number[],ranges:Offset[]) {
  const result:ChangedRange[]=[];
  for(const range of ranges){
    for(const m of body.slice(range.start,range.end).matchAll(/[^\r\n]+/gu)){
      const word=m[0].trim();
      if(!word)continue;
      const start=range.start+m.index!+m[0].indexOf(word);
      result.push({start,end:start+word.length,line:lineOf(starts,start)});
    }
  }
  return result;
}
function positions(note:KnowledgeNote,changes:NoteChange[]) {
  const stored=(note as IndexedNote).analysisEditPositions;
  if(stored?.bodyHash!==hashText(note.body))return readingChangeRanges(note,note.body,changes);
  const known=new Map(stored.marks.map(m=>[m.index,m.ranges] as const));
  if(stored.schema===2)return known;
  // Older caches deliberately omitted the first saved manuscript. Restore it
  // only from the actual addition record and its provable surviving source.
  const first=changes.findIndex(c=>c.field==='正文');
  if(first>=0 && !changes[first].before && !known.has(first)){
    const initial=readingChangeRanges(note,note.body,changes).get(first);
    if(initial?.length)known.set(first,initial);
  }
  return known;
}
export function projectRevisionRanges(note:KnowledgeNote,changes:NoteChange[]) {
  return positions(note,changes);
}

/** Capture source positions in the same transaction as the writer's actual delta.
 * Keep only still-visible marks. The original delta log holds before/after text. */
export function keepProjectRevisionPositions(previous:KnowledgeNote,next:KnowledgeNote):KnowledgeNote {
  if(previous.body===next.body)return next;
  const before=previous.body,after=next.body;
  const prevChanges=noteChanges(previous),changes=noteChanges(next);
  const fresh=changes.map((change,index)=>({change,index})).filter(e=>e.index>=prevChanges.length && e.change.field==='正文');
  const oldLines=before.split('\n'),newLines=after.split('\n'),oldStarts=lineOffsets(oldLines),newStarts=lineOffsets(newLines);
  const marks=new Map<number,ChangedRange[]>(), stable:Run[]=[];
  let oldFrom=0,newFrom=0,n=0;
  // Mirror the existing writer's line diff, including its large-document fallback.
  const matches=before && after && (oldLines.length+1)*(newLines.length+1)<=90000 ? matchingNoteLines(oldLines,newLines) : [];
  const reverse=matches.length ? reverseMatches(oldLines,newLines) : new Map<number,number>();
  for(const [i,j] of [...matches,[oldLines.length,newLines.length]]){
    const old=oldLines.slice(oldFrom,i).join('\n'),current=newLines.slice(newFrom,j).join('\n');
    if(old!==current){
      const {unchanged,added}=absoluteRuns(old,current,oldStarts[oldFrom],newStarts[newFrom]);
      // A whole line claimed by the opposite alignment may be a nearby
      // untouched duplicate. The stored before/after is still available.
      for(const span of unchanged){
        let pos=span.next;
        while(pos<span.next+span.length){
          const row=lineOf(newStarts,pos),end=Math.min(span.next+span.length,newStarts[row+1] ?? after.length);
          if(!reverse.has(row))stable.push({old:span.old+pos-span.next,next:pos,length:end-pos});
          pos=end;
        }
      }
      const item=fresh[n++];
      if(item && added.length)
        marks.set(item.index,visibleRanges(after,newStarts,added).filter(r=>!reverse.has(r.line)));
    }
    if(i<oldLines.length && j<newLines.length && reverse.get(j)===i){
      stable.push({old:oldStarts[i],next:newStarts[j],length:oldLines[i].length});
    }
    oldFrom=i+1;newFrom=j+1;
  }
  // A later edit can split an old mark. Preserve both surviving pieces.
  for(const [index,ranges] of positions(previous,prevChanges)){
    const mapped:Offset[]=[];
    for(const r of ranges)for(const span of stable){
      const start=Math.max(r.start,span.old),end=Math.min(r.end,span.old+span.length);
      if(start<end)mapped.push({start:span.next+start-span.old,end:span.next+end-span.old});
    }
    if(mapped.length)marks.set(index,visibleRanges(after,newStarts,mapped));
  }
  const result:IndexedNote={...next,analysisEditPositions:{schema:2,bodyHash:hashText(after),marks:
    Array.from(marks,([index,ranges])=>({index,ranges})).filter(row=>row.ranges.length)}};
  return result;
}
