import {noteQuoteLabel} from './noteDispatchPictures';

// Cues are for the writer. Only the short labels are inserted, never sample
// answers or product claims. The resulting list remains ordinary Markdown.
export const writingGuides=[
  {title:'做方案',question:'帮我理清这段方案的目标和限制，指出最影响选择的两个问题。信息不够的地方请直接问我。',fields:[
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
  const passages:WorkPassage[]=[];
  let offset=0,start=-1,fenced=false;
  function finish(){
    if(start<0)return;
    const raw=body.slice(start,offset);
    const text=raw.trim();
    const first=start+raw.indexOf(text);
    const label=noteQuoteLabel(text).replace(/\s+/g,' ').trim();
    if(text)passages.push({label:label||'附件段落',start:first,end:first+text.length});
    start=-1;
  }
  for(const line of body.split('\n')){
    if(fenced){
      if(/^\s*`{3}\s*$/.test(line))fenced=false;
    }else if(/^\s*`{3}quandeck\b/.test(line)){
      finish();fenced=true;
    }else if(!line.trim()||line.includes('`quandeck-idea:'))finish();
    else if(start<0)start=offset;
    offset+=line.length+1;
  }
  finish();
  return passages;
}
