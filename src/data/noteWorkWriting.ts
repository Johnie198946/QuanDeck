import {documentSpans} from './documentText';
import {noteQuoteLabel} from './noteDispatchPictures';

// Cues are for the writer. Only the short labels are inserted, never sample
// answers or product claims. The resulting list remains ordinary Markdown.
export const writingGuides=[
  {title:'做方案',question:'先理清方案要解决的问题和论证顺序。每节列一个判断，指出缺哪项证据或配图，先不写正文。',fields:[
    ['背景','谁遇到了什么问题？'],
    ['目标','希望谁做出什么改变？'],
    ['任务','先比较哪些方案，最终要交付什么？'],
    ['衡量方式','看到什么变化，才算有效？'],
  ]},
  {title:'开会',question:'这次会需要拍板什么？请从这段原文整理议题、缺少的材料和需要找谁确认的事。',fields:[
    ['议题','今天要定下哪一件事？'],
    ['已有材料','哪些事实和备选方案值得一起看？'],
    ['待确认','还缺谁的意见或哪条证据？'],
    ['会后行动','谁来做，什么时候看结果？'],
  ]},
  {title:'做复盘',question:'帮我对照预期和结果，区分已知事实和待验证的推测，再给出下次可以尝试的改进。',fields:[
    ['预期','当初想解决什么问题？'],
    ['结果','实际发生了什么，有哪些数据？'],
    ['判断','哪里奏效了，哪些假设需要改？'],
    ['下一步','下一次准备保留或改变什么？'],
  ]},
] as const;

export interface WorkPassage {label:string;start:number;end:number}

// The writer stores editor components as fenced Markdown. They have their own
// actions. Keep their JSON out of the picker, even next to normal paragraphs.
// Computing a full NoteSelection searches the entire note, so defer it until
// the user chooses a paragraph.
export function workPassages(body:string):WorkPassage[]{
  return documentSpans(body).flatMap(span=>{
    if(span.card||span.code)return [];
    const text=body.slice(span.start,span.end).replace(/^.*\x60quandeck-idea:.*$/gm,line=>' '.repeat(line.length));
    return [...text.matchAll(/^[^\n]*\S[^\n]*(?:\n(?![ \t\r]*\n)[^\n]+)*/gm)].map(match=>{
      const value=match[0].trim();
      const start=span.start+match.index+match[0].indexOf(value);
      return {start,end:start+value.length,label:noteQuoteLabel(value).replace(/\s+/g,' ').trim()||'附件段落'};
    });
  });
}
