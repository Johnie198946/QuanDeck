import {readSentence,readableCard,type SentenceBlock} from './sentenceCards';

export const blockTypes={idea:'想法',path:'思路',task:'任务',calendar:'日历',booking:'预订',route:'路线',flight:'航班'} as const;
export type BlockKind=keyof typeof blockTypes;
export type Properties=Record<string,string>;
export type Block={id:string;kind:BlockKind;fields:Properties;steps:Properties[]};
const fieldMap=(value:unknown):value is Properties=>!!value && typeof value==='object' && !Array.isArray(value) && Object.values(value).every(v=>typeof v==='string');
export function decodeNoteBlock(raw:string):Block|SentenceBlock|undefined {
  const sentence=readSentence(raw);
  if(sentence)return sentence;
  try{const b=JSON.parse(raw);
    if(b && Object.prototype.hasOwnProperty.call(blockTypes,b.kind) && typeof b.id==='string' && fieldMap(b.fields) && Array.isArray(b.steps) && b.steps.every(fieldMap))return b;
  }catch{/* A hand-edited code block can remain ordinary Markdown. */}
}
// Inline ideas use a code span so surrounding prose, emphasis, list items and table cells
// keep their position when Markdown is reopened. Existing standalone blocks keep their fence.
export const blockPattern = /^\x60{3}quandeck[ \t]*\r?\n([^\n]+)\r?\n\x60{3}[ \t]*$|\x60quandeck-idea:([^\x60\r\n]+)\x60/gm;

// Locate the original text by component identity. Older notes can serialize
// the same fields with different whitespace or escaped Unicode characters.
export function findIdeaPassage(body:string, id:string) {
  let found: {offset:number; markdown:string; idea:string} | undefined;
  for (const match of body.matchAll(blockPattern)) {
    const block=decodeNoteBlock(match[1] ?? match[2]);
    if (block?.kind !== 'idea' || block.id !== id) continue;
    if (found) return undefined;
    found={offset:match.index!,markdown:match[0],idea:block.fields.text ?? ''};
  }
  return found;
}

export function noteIdeaCards(body:string) {
  const cards = new Map<string,{id:string;text:string;task:boolean}>();
  const duplicates = new Set<string>();
  for (const match of body.matchAll(blockPattern)) {
    const block = decodeNoteBlock(match[1] ?? match[2]);
    if (block?.kind !== 'idea' || !block.id || Object.prototype.hasOwnProperty.call(Object.prototype,block.id)) continue;
    if (cards.has(block.id)) duplicates.add(block.id);
    cards.set(block.id,{id:block.id,text:block.fields.text ?? '',task:block.fields.flowTask==='1'});
  }
  for (const id of duplicates) cards.delete(id);
  return cards;
}

export function newIdeaCard(id:string, task:boolean) {
  return '\n\n' + ['```quandeck',JSON.stringify({id,kind:'idea',fields:task?{flowTask:'1'}:{},steps:[]}), '```'].join('\n') + '\n';
}

export function readableBlocks(value:string){
  return value.replace(blockPattern,(original,fenced:string,inline:string)=>{
    const block=decodeNoteBlock(fenced ?? inline);
    if(!block)return original;
    if(block.kind==='sentence')return readableCard(block.fields);
    return block.fields.title || block.fields.text || block.steps[0]?.title || block.fields.date || block.fields.category || blockTypes[block.kind];
  });
}
