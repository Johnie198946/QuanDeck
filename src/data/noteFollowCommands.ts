import type {KnowledgeNote} from './knowledgeNotes';
import {applyFollow,followLimit,followScope,locateTarget,nextWeekly,undoFollow,validateSetup,visibleFollows,type FollowCommand,type NoteFollow} from './noteFollow';
import {currentReview,readFollowReview,type FollowPlan} from './noteFollowPlan';
import {noteMaterials} from './projections/noteFollow';
import type {Snapshot} from './types';

const materialKeys=(note:KnowledgeNote,f:NoteFollow)=>noteMaterials(note,f.target).map(s=>s.stamp);
const dedupe=(values:string[])=>Array.from(new Set(values));
const conflict=()=>Error('笔记或跟进状态刚刚变化，请核对后再操作。');
function cancel(f:NoteFollow){
 delete f.running;delete f.manual;
}
function end(f:NoteFollow,now:number,reason:string){
 cancel(f);delete f.paused;delete f.error;
 f.ended=now;f.reason=reason;
}
export function syncFollowScope(note:KnowledgeNote,now:number){
 let changed=false;
 for(const f of note.agentFollows??[]){
   if(f.ended&&!f.review)continue;
   const reason=note.archivedAt?'笔记已归档':note.specProjectId||note.studio?.kind==='travel'||note.projectTripPlan||f.scope!==followScope(note)?'笔记归属已变化':'';
   if(reason||(!f.ended&&now>followLimit(f.until))){
     if(reason)delete f.review;
     end(f,now,reason||'已到结束日期');
     f.version++;changed=true;
   }
 }
 return changed;
}
function consume(f:NoteFollow,inputs:string[],slot?:number){
 f.seen=dedupe([...f.seen,...inputs]);
 if(f.trigger.kind==='weekly'&&slot!==undefined&&slot>=(f.next??0)){
   f.lastWeek=slot;f.next=nextWeekly(f.trigger,slot);
 }
}
function rememberChanges(note:KnowledgeNote,run:()=>void){
 const snapshots=visibleFollows(note).map(f=>{
   try{return {f,before:new Set(materialKeys(note,f))}}catch{return}
 });
 run();
 // Acceptance and undo are edits made by this workflow, not new evidence for
 // other rules. Keep genuinely new materials that arrived during review queued.
 for(const s of snapshots)if(s){
   try{s.f.seen=dedupe([...s.f.seen,...materialKeys(note,s.f).filter(v=>!s.before.has(v))])}catch{/* A moved anchor is handled by its own check. */}
 }
}
export function changeFollow(note:KnowledgeNote,c:FollowCommand,now:number,project?:Snapshot){
 if(note.id!==c.noteId||note.archivedAt||note.revision!==c.revision||followScope(note)!==c.scope)throw conflict();
 syncFollowScope(note,now);
 if(c.action==='create'||c.action==='edit'){
   const existing=c.action==='edit'?note.agentFollows?.find(r=>r.id===c.id):undefined;
   if(c.action==='edit'&&(!existing||existing.version!==c.version||existing.scope!==c.scope||
     existing.ended||existing.running||existing.review))throw conflict();
   const setup=validateSetup(note,c.setup,now),{target,trigger}=setup;
   const loc=locateTarget(note,target);
   const active=visibleFollows(note);
   if(!existing&&active.length>=20)throw Error('这篇笔记已有 20 个跟进，请先结束不再需要的跟进。');
   if(active.some(f=>{
     if(f===existing||f.trigger.kind!==trigger.kind||f.target.kind!==target.kind)return false;
     if(target.kind==='matrix'&&f.target.kind==='matrix')return target.id===f.target.id;
     if(target.kind==='quote'&&f.target.kind==='quote'){
       try{return loc.start===locateTarget(note,f.target).start}catch{return false}
     }
     return setup.goal.replace(/\s/g,'')===f.goal.replace(/\s/g,'')&&JSON.stringify(f.trigger)===JSON.stringify(trigger);
   }))throw Error('已有相同的跟进，请直接查看或继续。');
   const f:NoteFollow={...setup,id:crypto.randomUUID(),version:1,scope:c.scope,label:loc.label,created:now,
     seen:noteMaterials(note,target).map(s=>s.stamp),next:trigger.kind==='weekly'?nextWeekly(trigger,now):undefined};
   if(existing){
     const same=JSON.stringify(existing.target)===JSON.stringify(target)&&JSON.stringify(existing.trigger)===JSON.stringify(trigger);
     if(same){f.seen=existing.seen;f.next=existing.next}
     Object.assign(existing,f,{id:existing.id,created:existing.created,version:existing.version+1});
     delete existing.error;delete existing.manual;
     if(!same){
       if(JSON.stringify(existing.applied?.target)!==JSON.stringify(target))delete existing.applied;
       delete existing.lastWeek;
     }
     return existing;
   }
   const history=(note.agentFollows??[]).filter(r=>r.ended&&!r.review).slice(0,12);
   note.agentFollows=[f,...active,...history];
   return f;
 }
 const f=note.agentFollows?.find(r=>r.id===c.id);
 if(!f||f.version!==c.version||f.scope!==c.scope||f.ended&&!f.review&&c.action!=='undo')throw conflict();
 switch(c.action){
   case 'pause':
     if(f.paused||f.ended)throw conflict();
     cancel(f);f.paused=true;break;
   case 'resume':
     if(!f.paused||f.ended)throw conflict();
     delete f.paused;break;
   case 'end':
     delete f.review;end(f,now,'已手动结束');break;
   case 'retry':
     if(!f.error||f.paused||f.running)throw conflict();
     delete f.error;break;
   case 'check':
     if(f.manual||f.paused||f.running||f.review||f.error||f.trigger.kind==='condition')throw conflict();
     f.manual=true;break;
   case 'refresh':
     if(!f.review||f.ended||f.paused)throw conflict();
     delete f.review;delete f.error;
     if(f.trigger.kind==='weekly'&&f.next&&f.next>now)f.manual=true;
     break;
   case 'accept':
   case 'dismiss':{
     const r=f.review;
     if(!r||f.running)throw conflict();
     if(c.action==='accept'){
       if(!currentReview(note,f,project))throw Error('原文或依据已变化，请重新核对。');
       rememberChanges(note,()=>applyFollow(note,f,r,c.rows??[],now));
     }
     consume(f,r.inputs,r.slot);
     f.last={at:now,text:c.action==='accept'?'已采纳 '+f.applied!.count+' 处':'已保留原文',requestId:r.id};
     delete f.review;
     if(f.trigger.kind==='condition'&&r.edits.length)end(f,now,'已完成一次跟进');
     break;
   }
   case 'undo':
     if(f.running||f.review)throw conflict();
     rememberChanges(note,()=>undoFollow(note,f,now));
     f.last={at:now,text:'已撤销采纳'};break;
   default:throw Error('未识别的跟进操作。');
 }
 f.version++;return f;
}
export function claimFollow(f:NoteFollow,plan:FollowPlan,now:number,id:string){
 if(f.running||f.paused||f.ended||f.error||f.review)throw conflict();
 f.version++;
 if(plan.empty){
   consume(f,[],plan.slot);f.last={at:now,text:plan.empty};cancel(f);return;
 }
 f.running={at:now,id,input:plan.input,slot:plan.slot};
}
export function failFollow(f:NoteFollow,now:number,error:string){
 f.last={at:now,text:'本次未完成',requestId:f.running?.id};f.error=error;
 // A failed manual request remains manual when the user explicitly retries.
 delete f.running;f.version++;
}
export function finishFollow(note:KnowledgeNote,f:NoteFollow,plan:FollowPlan,now:number,id:string,answer:string,project?:Snapshot){
 if(f.running?.id!==id||f.running.input!==plan.input||f.paused||f.ended||f.scope!==followScope(note)||note.archivedAt)throw conflict();
 const review=readFollowReview(plan,f,answer,id,now);
 if(!currentReview(note,{...f,review},project))throw Error('核对期间原文或材料已变更，请重试。');
 cancel(f);f.version++;
 if(!review.edits.length&&!review.uncertain.length){
   consume(f,review.inputs,review.slot);f.last={at:now,text:'无需改动 · '+review.summary,requestId:id};
 }else f.review=review;
}
