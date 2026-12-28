import type {KnowledgeNote} from './knowledgeNotes';
import {mutateKnowledge} from './knowledgeStore';
import {scopeKey,type NotePoint} from './workNote';
import {emptyPreparation} from './taskPreparation';
import {materialKinds,preparationText,maskedExcerpt,checkMaterialText,type TaskPreparation} from './taskPreparation';
import {preparationChoices} from './taskExcerpts';
export * from './taskPreparation';
export * from './taskExcerpts';

// This is an editable proposal. Only the caller's existing save/send gestures
// can persist it. A suggested question never becomes a source excerpt.
export function checkQuestionDraft(note:KnowledgeNote,point:NotePoint,base=emptyPreparation()){
  const goal=base.goal.split('\n').includes(point.question)?base.goal:[base.goal,point.question].filter(Boolean).join('\n');
  if(goal.length>1000)throw Error('合并后目标超过 1,000 字，请先精简原草稿。');
  const matches=point.quote?preparationChoices(note).filter(row=>row.source==='正文'&&row.text.includes(point.quote)):[];
  const row=matches.length===1&&matches[0].text.indexOf(point.quote)===matches[0].text.lastIndexOf(point.quote)?matches[0]:undefined;
  const excerpts=row&&!base.excerpts.some(x=>x.key===row.key)?[...base.excerpts,{...row,kind:'data' as const}]:base.excerpts;
  return {...base,goal,excerpts};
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
  checkMaterialText(value,value.goal);
  return preparationText(value);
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
