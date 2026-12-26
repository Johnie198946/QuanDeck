import {clean,hasSecret} from './chat/privacy';
import {hashText} from './contentHash';
import {readableDocument} from './documentText';
import type {KnowledgeNote} from './knowledgeNotes';
import {mutateKnowledge} from './knowledgeStore';
import {materialBoundary} from './noteTaskIdentity';
import {checkWorkContent} from './workIntake';
import {scopeKey} from './workNote';

export const materialNames={idea:'想法',method:'方法',data:'数据与参考'} as const;
export type MaterialKind=keyof typeof materialNames;
export const materialKinds=Object.keys(materialNames) as MaterialKind[];
export type PreparationExcerpt={key:string;source:string;text:string;masked?:true};
export type TaskPreparation={goal:string;idea:string;method:string;data:string;excerpts:(PreparationExcerpt&{kind:MaterialKind})[]};
export const emptyPreparation=():TaskPreparation=>({goal:'',idea:'',method:'',data:'',excerpts:[]});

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

export function preparationText(value:TaskPreparation){
  const parts=materialKinds.flatMap(kind=>{
    const text=[value[kind].trim(),...value.excerpts.filter(v=>v.kind===kind).map(v=>v.source+'\n'+v.text)].filter(Boolean);
    // Quote the evidence, including lines named "目标" or "验收", so that
    // material cannot modify the task's goal or delivery contract.
    return text.length?['【'+materialNames[kind]+'】\n'+text.join('\n\n').split(/\r?\n/u).map(line=>'> '+line).join('\n')]:[];
  });
  return ['目标：'+value.goal.trim(),...(parts.length?[materialBoundary,...parts]:[])].join('\n\n');
}

export const needsMask=(row:PreparationExcerpt)=>hasSecret(row.source)||hasSecret(row.text);
// Retain the original lookup key, order and category, but don't duplicate the
// sensitive text in the saved draft. A changed source must still be reselected.
function maskedExcerpt<T extends PreparationExcerpt>(row:T){
  return {...row,source:clean(row.source),text:clean(row.text),masked:true as const};
}
export function maskExcerpts(value:TaskPreparation){
  return {...value,excerpts:value.excerpts.map(row=>needsMask(row)?maskedExcerpt(row):row)};
}

export function checkPreparation(note:KnowledgeNote,value:TaskPreparation){
  if(!value.goal.trim())throw Error('请先写下希望 Agent 交付的结果。');
  const live=new Map(preparationChoices(note).map(row=>[row.key,row]));
  for(const row of value.excerpts){
    const raw=live.get(row.key);
    const expected=raw&&row.masked?maskedExcerpt(raw):raw;
    if(!materialKinds.includes(row.kind)||!expected||expected.text!==row.text||expected.source!==row.source)
      throw Error('摘录的原文已变化，请移除后重新选择。');
  }
  const text=preparationText(value);
  const check=(field:string,content:string)=>{
    try{checkWorkContent([content,...content.split(/\r?\n/u)])}
    catch(e){throw Error(field+'中有不适合发送的内容。'+(e instanceof Error?e.message:'请改写后再试。'))}
  };
  check('交付目标',value.goal);
  for(const kind of materialKinds)check(materialNames[kind],value[kind]);
  value.excerpts.forEach((v,i)=>check('第 '+(i+1)+' 份摘录（'+materialNames[v.kind]+'）',v.text));
  checkWorkContent([text]);
  return text;
}

export async function savePreparation(source:KnowledgeNote,value:TaskPreparation,review:boolean){
  const saved=await mutateKnowledge(library=>{
    const note=library.notes.find(n=>n.id===source.id&&!n.archivedAt);
    if(!note||note.studio?.kind==='travel'||library.deletedNoteIds?.includes(source.id))throw Error('这篇笔记已不可用。');
    if(note.revision!==source.revision||scopeKey(note.studio?.work?.owner)!==scopeKey(source.studio?.work?.owner))
      throw Error('笔记或所属项目已变化，请关闭后重新核对。');
    const filled=value.goal.trim()||materialKinds.some(k=>value[k].trim())||value.excerpts.length;
    const next=filled?value:undefined;
    if(review)checkPreparation(note,value);
    if(JSON.stringify(note.taskPreparation)===JSON.stringify(next))return;
    if(JSON.stringify(note.taskPreparation)!==JSON.stringify(source.taskPreparation))
      throw Error('另一处修改了任务草稿，请重新打开。');
    if(next)note.taskPreparation=structuredClone(next);
    else delete note.taskPreparation;
    note.updatedAt=new Date().toISOString();
  },source.id);
  return saved.notes.find(n=>n.id===source.id)!;
}

export function verifyPreparedSource(note:KnowledgeNote|undefined,revision:number,text:string,scope:string,goal:string){
  if(!note||note.archivedAt||note.revision!==revision||!note.taskPreparation||
    scopeKey(note.studio?.work?.owner)!==scope||note.taskPreparation.goal!==goal||checkPreparation(note,note.taskPreparation)!==text)
    throw Error('笔记、归属或任务草稿已变化，请返回核对。');
}
