import type {KnowledgeNote,NoteSelection} from './knowledgeNotes';
import {locateSelection,makeSelection,updateNote} from './knowledgeNotes';
import {hashText} from './contentHash';
import {chartSeries} from './workChart';
import {documentSpans} from './documentText';
import {readWorkBlock,markdown,readPaper,stampPaper} from './workPaper';
import {scopeKey,type WorkBlock} from './workNote';
import {clean,hasSecret,isLocalOnly} from './chat/privacy';

export type FollowTarget={kind:'note'}|{kind:'matrix';id:string}|{kind:'quote';selection:NoteSelection};
export type FollowTrigger={kind:'change'}|{kind:'condition';keywords:string}|{kind:'weekly';day:number;time:string;project:boolean};
export type FollowAgent={agentId:string;connectionId:string;name:string;binding?:string};
export type FollowSetup={goal:string;target:FollowTarget;trigger:FollowTrigger;agent:FollowAgent;until?:string};
export type FollowSource={key:string;label:string;text:string;stamp:string};
export type FollowProof=Pick<FollowSource,'key'|'label'|'stamp'>&{quote:string};
export type FollowEdit={row:number;before:string[];after:string[];proof:FollowProof[]};
export type FollowReview={id:string;at:number;summary:string;edits:FollowEdit[];uncertain:string[];inputs:string[];target:string;slot?:number};
type Applied={at:number;revision:number;hash:string;offset:number;size:number;original:string;target:FollowTarget;count:number};
export type NoteFollow=FollowSetup&{
 id:string;version:number;scope:string;created:number;label:string;
 paused?:boolean;ended?:number;reason?:string;seen:string[];next?:number;lastWeek?:number;
 running?:{id:string;at:number;input:string;slot?:number};error?:string;review?:FollowReview;
 applied?:Applied;last?:{at:number;text:string;requestId?:string};manual?:boolean;
};
export type FollowCommand={noteId:string;revision:number;scope:string}&(
 {action:'create';setup:FollowSetup}|{action:'edit';id:string;version:number;setup:FollowSetup}|
 {action:'pause'|'resume'|'end'|'retry'|'dismiss'|'accept'|'undo'|'check'|'refresh';id:string;version:number;rows?:number[]});
export const followScope=(note:KnowledgeNote)=>JSON.stringify([scopeKey(note.studio?.work?.owner),note.studio?.membershipRevision??0]);
export const isPrivate=(s:string)=>hasSecret(s)||s.split(/\r?\n/).some(isLocalOnly);
export function nextWeekly(trigger:Extract<FollowTrigger,{kind:'weekly'}>,now:number){
 const d=new Date(now),[h,m]=trigger.time.split(':').map(Number);
 d.setDate(d.getDate()+(trigger.day-d.getDay()+7)%7);
 d.setHours(h,m,0,0);
 if(d.getTime()<=now){d.setDate(d.getDate()+7);d.setHours(h,m,0,0)}
 return d.getTime();
}
export function latestWeekly(t:Extract<FollowTrigger,{kind:'weekly'}>,now:number){
 const d=new Date(nextWeekly(t,now)),[h,m]=t.time.split(':').map(Number);
 d.setDate(d.getDate()-7);d.setHours(h,m,0,0);
 return d.getTime();
}
export const followLimit=(date?:string)=>date?new Date(date+'T23:59:59.999').getTime():Infinity;
export function followSummary(t:FollowTrigger){
 if(t.kind==='condition')return '等到「'+t.keywords+'」后执行一次';
 if(t.kind==='weekly')return '每周'+'日一二三四五六'[t.day]+' '+t.time;
 return '有新材料时核对';
}
export function followState(f:NoteFollow){
 if(f.review)return '待确认';
 if(f.ended)return '已结束';
 if(f.paused)return '已暂停';
 if(f.error)return '需处理';
 if(f.running||f.manual)return '核对中';
 if(f.trigger.kind==='condition')return '等材料';
 if(f.trigger.kind==='weekly')return '已排期';
 return '跟进中';
}
export const visibleFollows=(note:KnowledgeNote)=>!note.archivedAt?(note.agentFollows??[]).filter(f=>!f.ended||f.review):[];

export type Located={start:number;end:number;label:string;rows:string[][];matrix?:WorkBlock;stamp:string};
export function locateTarget(note:KnowledgeNote,target:FollowTarget):Located{
 const {body}=note;
 if(target.kind==='note')return {start:body.length,end:body.length,label:'整篇笔记',rows:[],stamp:'note'};
 if(target.kind==='quote'){
   const start=locateSelection(body,target.selection),q=target.selection.quote;
   if(start!==undefined&&q.trim()&&q.length<=3600&&documentSpans(body).some(s=>!s.code&&!s.card&&start>=s.start&&start+q.length<=s.end))
    return {start,end:start+q.length,label:q.slice(0,42),rows:[[q]],stamp:hashText(q)};
 }else if(target.kind==='matrix'){
   const matches=documentSpans(body).filter(s=>s.card?.id===target.id);
   const span=matches[0];
   if(matches.length===1&&span?.card){
     const matrix=readWorkBlock(span.card.id,span.card.fields);
     if(matrix.type==='matrix'&&matrix.cells?.length)return {start:span.start,end:span.end,label:matrix.text,
       rows:matrix.cells,matrix,stamp:hashText(body.slice(span.start,span.end))};
   }
 }
 throw Error('跟进位置已改变或无法唯一定位，请重新选择。');
}

export function validateSetup(note:KnowledgeNote,setup:FollowSetup,now:number):FollowSetup{
 if(note.projectTripPlan||note.studio?.kind==='travel'||note.specProjectId||note.archivedAt)throw Error('请打开可编辑的笔记。');
 const {agent,trigger:t,target,until}=setup;
 const goal=setup.goal.trim();
 if(isLocalOnly(note.studio?.seed||'')||isLocalOnly(note.body))throw Error('这篇笔记标记为仅本机，未开启自动跟进。');
 if(!goal||goal.length>800||isPrivate(goal)||clean(goal)!==goal)throw Error('请填写可交给 Agent 的跟进要求，最多 800 字。');
 if(![agent.agentId,agent.connectionId,agent.name].every(v=>typeof v==='string'&&v.trim()&&v.length<=256))
   throw Error('请选择已连接的 Agent。');
 if(until!==undefined&&(!/^\d{4}-\d{2}-\d{2}$/.test(until)||!(followLimit(until)>now)||new Date(until+'T12:00:00Z').toISOString().slice(0,10)!==until))throw Error('请重新选择结束日期。');
 let trigger:FollowTrigger;
 if(t.kind==='weekly'){
   if(!Number.isInteger(t.day)||t.day<0||t.day>6||!/^([01]\d|2[0-3]):[0-5]\d$/.test(t.time)||target.kind!=='note'||t.project&&!note.studio?.work?.owner)
     throw Error('请确认周报时间和所属项目。');
   trigger={kind:'weekly',day:t.day,time:t.time,project:!!t.project};
   if(nextWeekly(trigger,now)>followLimit(until))throw Error('结束日期早于首次交付。');
 }else if(t.kind==='condition'){
   const keywords=t.keywords.trim();
   if(!keywords||keywords.length>80||isPrivate(keywords)||clean(keywords)!==keywords)throw Error('请填写等待的材料关键词。');
   trigger={kind:'condition',keywords};
 }else if(t.kind==='change')trigger={kind:'change'};
 else throw Error('请选择触发方式。');
 const loc=locateTarget(note,target);
 if(isPrivate([loc.label,...loc.rows.flat()].join('\n'))||[loc.label,...loc.rows.flat()].some(v=>clean(v)!==v.trim()))
   throw Error('跟进对象包含仅限本机或不适合发送的内容，请调整后再试。');
 return {goal,agent:{agentId:agent.agentId,connectionId:agent.connectionId,name:agent.name},trigger,until,
   target:target.kind==='quote'?{kind:'quote',selection:makeSelection(note.body,loc.start,loc.end)}:
     target.kind==='matrix'?{kind:'matrix',id:target.id}:{kind:'note'}};
}

function replace(note:KnowledgeNote,start:number,end:number,text:string,now:number){
 const body=note.body.slice(0,start)+text+note.body.slice(end);
 if(body.length>50000)throw Error('采纳后正文会超过 5 万字，请先精简。');
 const paper=note.studio?.work?readPaper(note):undefined;
 Object.assign(note,updateNote(note,{title:note.title,body,editVisit:crypto.randomUUID()},new Date(now).toISOString()));
 if(note.studio){
   note.studio.manual=true;
   if(note.studio.work&&paper){
     const next=readPaper(note);
     // Keep anchors on unchanged paragraphs, even for an appended multi-line draft.
     let i=0;
     while(i<paper.blocks.length&&i<next.blocks.length){
       const a=paper.blocks[i],b=next.blocks[i];
       if(a.type!==b.type||(a.text!==b.text&&paper.blocks.length!==next.blocks.length))break;
       if(!b.card&&!b.turn)b.id=a.id;
       i++;
     }
     stampPaper(note.studio.work,next,note.revision);
   }
 }
}
export function applyFollow(note:KnowledgeNote,f:NoteFollow,review:FollowReview,rows:number[],now:number){
 const loc=locateTarget(note,f.target);
 if(loc.stamp!==review.target)throw Error('原文已变化，请重新核对。');
 const chosen=review.edits.filter(e=>rows.includes(e.row));
 if(!chosen.length||chosen.length!==rows.length)throw Error('请重新选择要采纳的改动。');
 let text:string;
 if(loc.matrix){
   const cells=loc.rows.map(row=>[...row]);
   for(const edit of chosen){
     if(edit.row<1||JSON.stringify(cells[edit.row])!==JSON.stringify(edit.before))throw Error('表格已变化，请重新核对。');
     cells[edit.row]=edit.after;
   }
   if(loc.matrix.chart&&!chartSeries(cells,loc.matrix.chart))throw Error('所选修改无法生成原图，请核对数值和合计后重新选择。');
   text=markdown({...loc.matrix,cells});
 }else{
   text=chosen[0].after[0];
   if(f.target.kind==='note'&&note.body)text='\n\n'+text;
 }
 const original=note.body.slice(loc.start,loc.end),target=f.target;
 replace(note,loc.start,loc.end,text,now);
 if(target.kind==='quote'){
   f.target={kind:'quote',selection:makeSelection(note.body,loc.start,loc.start+text.length)};
   f.label=text.slice(0,42);
 }
 f.applied={at:now,revision:note.revision,hash:hashText(note.body),offset:loc.start,size:text.length,original,target,count:chosen.length};
}
export function undoFollow(note:KnowledgeNote,f:NoteFollow,now:number){
 const a=f.applied;
 if(!a||a.revision!==note.revision||a.hash!==hashText(note.body))throw Error('采纳后正文已有其他改动，已保留当前版本。');
 replace(note,a.offset,a.offset+a.size,a.original,now);
 f.target=a.target;f.label=locateTarget(note,f.target).label;delete f.applied;
}
