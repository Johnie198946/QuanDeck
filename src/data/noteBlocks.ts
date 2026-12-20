import {readSentence,type SentenceBlock} from './sentenceCards';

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
