import {hashText} from '../contentHash';
import {clean} from '../chat/privacy';
import {documentSpans} from '../documentText';
import type {KnowledgeNote} from '../knowledgeNotes';
import {isPrivate,locateTarget,type FollowSource,type FollowTarget} from '../noteFollow';
import type {Snapshot} from '../types';
import {writingDirectory} from './workWriting';
import {weeklyWorkFacts,weeklyFactLabels} from '../weeklyWorkFacts';
import {dateInZone} from '../timeline';
import {reportRange} from '../workReport';
import {readableCard} from '../sentenceCards';

// The same text, pasted twice or present in a clip and a paragraph, is one input.
// Source labels and excerpts are generated here, never by a model.
function collector(){
 const stamps=new Set<string>(),rows:FollowSource[]=[];
 function add(label:string,value:string){
   if(!value?.trim()||isPrivate(value)||isPrivate(label))return;
   const text=clean(value);
   if(!text)return;
   const stamp=hashText(text.replace(/\s+/g,' '));
   if(stamps.has(stamp))return;
   stamps.add(stamp);
   rows.push({key:'S'+(rows.length+1),label:clean(label).slice(0,100),text,stamp});
 }
 return {add,rows};
}
export function noteMaterials(note:KnowledgeNote,target:FollowTarget,until=Infinity){
 const {rows,add}=collector(),loc=locateTarget(note,target);
 const body=note.body;
 for(const span of documentSpans(body)){
   if(span.code||span.card&&span.start===loc.start&&target.kind==='matrix')continue;
   if(span.card){
     add('正文卡片',readableCard(span.card.fields));
     continue;
   }
   const text=target.kind==='quote'&&span.start<=loc.start&&span.end>=loc.end?
     body.slice(span.start,loc.start)+'\n'+body.slice(loc.end,span.end):body.slice(span.start,span.end);
   for(const line of text.split('\n'))add('笔记正文',line);
 }
 for(const [i,c] of (note.studio?.clips??[]).entries()){
   if(c.addedAt&&Date.parse(c.addedAt)>until)continue;
   const title=c.title&&!c.body.startsWith(c.title)?c.title:'补充材料 '+(i+1);
   add(title,c.body||c.url);
 }
 for(const r of note.records??[])if(Date.parse(r.createdAt)<=until&&(!r.project?.id||note.studio?.work?.owner?.project===r.project.id))
   add(r.title||'笔记记录',r.body);
 for(const turn of note.studio?.turns??[]){
   if(turn.error||!turn.result?.photoPages?.length||Date.parse(turn.result.at)>until||isPrivate(turn.question))continue;
   for(const page of turn.result?.photoPages??[])if(note.attachments.some(a=>a.id===page.fileId))
     add('图片摘录 · 图 '+page.number,page.text);
 }
 return rows;
}
export function weekRange(slot:number){
 const zone=Intl.DateTimeFormat().resolvedOptions().timeZone;
 const end=dateInZone(slot,zone),{start}=reportRange(end,'week');
 return {start,end,zone};
}
// Weekly activity is only an index. Read user-visible tasks and progress
// through the writing directory, not raw events, private memos or chat logs.
export function weeklyMaterials(note:KnowledgeNote,snapshot:Snapshot|undefined,slot:number){
 const owner=note.studio?.work?.owner;
 if(!owner||!snapshot||snapshot.project.id!==owner.project||snapshot.project.deletedAt)throw Error('所属项目已不可用，请重新设置跟进。');
 const {start,end,zone}=weekRange(slot);
 const directory=writingDirectory([snapshot],[]);
 if(owner.sub&&!directory.projects.some(p=>p.scope.sub===owner.sub))throw Error('原子项目已不可用，请重新设置跟进。');
 const tasks=new Map(directory.tasks.filter(t=>!owner.sub||t.owner.sub===owner.sub).map(t=>[t.task,t]));
 const {rows,add}=collector();
 for(const fact of weeklyWorkFacts([snapshot],[],undefined,start,end,zone)){
   if(fact.kind==='schedule'||fact.privateMemo||fact.discarded||!fact.task||fact.project!==owner.project||!fact.at||Date.parse(fact.at)>slot)continue;
   const task=tasks.get(fact.task);
   if(!task||isPrivate(task.title))continue;
   const label=fact.date+' · '+task.title;
   if(fact.weeklyKind!=='progress')add(label,task.title+' · '+weeklyFactLabels[fact.weeklyKind]+'（'+fact.date+'）');
 }
 for(const task of tasks.values())for(const progress of task.progress){
   const at=Date.parse(progress.at);
   if(!Number.isFinite(at)||at>slot||dateInZone(at,zone)<start||isPrivate(progress.text))continue;
   add(dateInZone(at,zone)+' · '+task.title,task.title+' · '+progress.text);
 }
 return rows;
}
