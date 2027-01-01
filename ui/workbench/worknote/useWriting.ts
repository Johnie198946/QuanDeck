import {useEffect,useRef,useState} from 'react';
import {registerBlockEditor} from '../../../src/components/knowledge/noteDraft';
import {useWorkdeck} from '../../../src/state/WorkdeckContext';
import type {KnowledgeNote} from '../../../src/data/knowledgeNotes';
import {pastedMarkdown,withPastedImages,type ClipboardPaste} from '../../../src/data/notePaste';
import {adopt,appendPaperText,insertPaperMedia,paperText,readPaper,type Paper} from '../../../src/data/workPaper';
import {whenLabel,slotLabel} from '../../../src/data/projections/progressTargets';
import {taskKey,scopeKey} from '../../../src/data/workNote';
import {checkDelivery,deliverWriting,saveWriting,syncItems,withdrawWriting} from '../../../src/data/workStore';
import {message} from './Projects';
import type {Entry,Offer} from './model';

function snapshot(paper:Paper,title:string,field:string,delivery?:string):Entry{
 return {paper,title,field,time:new Date().toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'}),delivery};
}
export function useWriting(note:KnowledgeNote){
 const {api,projectSnapshots,refreshProjects,toast}=useWorkdeck();
 const [paper,display]=useState(()=>readPaper(note)),[undo,remember]=useState<Entry[]>([]),[redo,future]=useState<Entry[]>([]);
 const [fault,warn]=useState(''),[locked,toggle]=useState(false);
 const busy=useRef(false),source=useRef(note),current=useRef(paper),visit=useRef(crypto.randomUUID());
 const typing=useRef({field:'',time:0}),edited=useRef(false),timer=useRef<number>(undefined);
 const chain=useRef(Promise.resolve()),saving=useRef(false);
 // Only the sidebar's reading estimate may lag. Edits, undo and commands
 // always use the current paper, including during an outstanding save.
 const [readingPreview,preview]=useState(paper);
 useEffect(()=>{
   if(!edited.current||!typing.current.field){preview(paper);return}
   const wait=window.setTimeout(()=>preview(paper),200);
   return ()=>clearTimeout(wait);
 },[paper]);
 useEffect(()=>{
   if(saving.current||busy.current||note.revision<source.current.revision)return;
   if(note.revision>source.current.revision){
     if(edited.current){warn('正文在另一处更新。本页修改仍在，先复制保留再重新打开。');return}
     const latest=readPaper(note);
     current.current=latest;display(latest);remember([]);future([]);
   }
   source.current=note;
 },[note]);
 function flush(){
   clearTimeout(timer.current);
   const work=async()=>{
     if(!edited.current)return;
     const next=current.current;
     saving.current=true;
     try{
       const result=await saveWriting(source.current,next,visit.current);
       source.current=result;
       if(next===current.current){
         edited.current=false;warn('');
       }
     }catch(e){warn(message(e));throw e}finally{saving.current=false}
   };
   const pending=chain.current.then(work);
   chain.current=pending.catch(()=>{});
   return pending.then(()=>source.current);
 }
 useEffect(()=>registerBlockEditor(note.id,flush),[note.id]);
 useEffect(()=>{
   const save=()=>{if(edited.current)void flush().catch(()=>{})};
   const blur=()=>{if(document.visibilityState!=='visible')save()};
   window.addEventListener('pagehide',save);document.addEventListener('visibilitychange',blur);
   return ()=>{window.removeEventListener('pagehide',save);document.removeEventListener('visibilitychange',blur);save()};
 },[]);
 function mark(next:Paper){
   current.current=next;display(next);edited.current=true;
   clearTimeout(timer.current);timer.current=window.setTimeout(()=>void flush().catch(()=>{}),330);
 }
 function modify(field:string,fn:(p:Paper)=>Paper,title='编辑正文'){
   if(busy.current)return;
   const before=current.current,next=fn(before),now=Date.now();
   if(next===before)return;
   if(!field||typing.current.field!==field||now-typing.current.time>1250){
     remember(prev=>[snapshot(before,title,field),...prev.slice(0,23)]);
     visit.current=crypto.randomUUID();
   }
   typing.current={field,time:now};future(old=>old.length?[]:old);mark(next);
 }
 async function exclusive(action:()=>Promise<void>,onError?:(e:unknown)=>void){
   if(busy.current)return;
   busy.current=true;toggle(true);
   try{await action()}catch(error){if(onError)onError(error);else toast(message(error),'error')}finally{busy.current=false;toggle(false)}
 }
 async function sync(id:string){
   try{
     source.current=await deliverWriting(api,note.id,id);
     const rows=source.current.studio!.work!.deliveries![id].updates;
     const x=rows[0];
     const p=projectSnapshots.find(s=>s.project.id===x.schedule?.projectId||Object.keys(s.tasks).some(k=>taskKey(s.project.id,k)===x.task));
     const task=p&&Object.values(p.tasks).find(t=>taskKey(p.project.id,t.id)===x.task);
     const path=[p?.project.name,task?.title,x.schedule&&(task?.title===x.schedule.title?whenLabel(x.schedule):slotLabel(x.schedule))].filter(Boolean).join(' / ');
     toast(rows.length>1?'已同步 '+rows.length+' 条进展':'已记录到 '+(path||'所选目标'),{noteId:note.id});
   }catch(e){toast('进展已留在笔记，同步未完成。'+message(e),'error')}
   finally{await refreshProjects()}
 }
 // A format change immediately after a paste belongs to the same undo step.
 // A later key stroke or remote refresh invalidates the transient choice.
 function changePaper(expected:Paper,next:Paper,title:string,amend=false){
   if(busy.current||current.current!==expected)throw Error('正文已变化，请重新操作。');
   if(amend)mark(next);
   else modify('',()=>next,title);
 }
 async function appendReply(body:string,text:string,verify:(note:KnowledgeNote)=>void,done:(id:string)=>void){
   if(busy.current)throw Error('正在保存上一次修改。');
   await exclusive(async()=>{
     const saved=await flush(),before=current.current;
     if(saved.body!==body||paperText(before.blocks)!==body)throw Error('正文已变化，请重新选段。');
     const {next,focus}=appendPaperText(before,text);
     const result=await saveWriting(saved,next,crypto.randomUUID(),undefined,undefined,verify);
     source.current=result;current.current=next;display(next);warn('');
     typing.current.field='';future([]);
     remember(old=>[snapshot(before,'摘录回复',''),...old.slice(0,23)]);
     done(focus);
   },error=>{throw error});
 }
 function paste(at:Parameters<typeof insertPaperMedia>[1],input:ClipboardPaste,done:(id:string)=>void){
   if(busy.current){toast('正在保存，请稍后再粘贴。');return}
   return exclusive(async()=>{
     const saved=await flush(),before=current.current;
     const {next,focus,result}=await withPastedImages(input.images,async files=>{
       const parts=pastedMarkdown(input.links,files);
       if(input.text)parts.unshift(input.text);
       const {next,focus}=insertPaperMedia(before,at,parts);
       const result=await saveWriting(saved,next,crypto.randomUUID(),undefined,files);
       return {next,focus,result};
     });
     source.current=result;current.current=next;display(next);warn('');
     typing.current={field:'',time:Date.now()};future([]);
     remember(old=>[snapshot(before,input.images.length?'粘贴图片':'粘贴链接',''),...old.slice(0,23)]);
     done(focus);
   },error=>toast(message(error),'error'));
 }
 function apply(o:Offer,done:(ids:string[])=>void,options:{onError?:(e:unknown)=>void;flushLayout?:()=>Promise<KnowledgeNote|undefined>}={}){
   return exclusive(async()=>{
     const layout=await options.flushLayout?.();
     const draft=await flush();
     const saved=layout&&layout.revision>draft.revision?layout:draft;
     const before=saved===draft?current.current:readPaper(saved);
     const upcoming=adopt(before,o);
     const updates=syncItems(o,scopeKey(saved.studio?.work?.owner));
     await checkDelivery(api,updates,note.id);
     const result=await saveWriting(saved,upcoming,crypto.randomUUID(),o);
     source.current=result;current.current=upcoming;display(upcoming);warn('');
     typing.current.field='';future([]);
     remember(old=>[snapshot(before,o.to.field?'修改'+o.to.field.label:o.to.existing?'更新原表':o.to.replace?'替换选段':updates.length?'记录进展':'插入内容',o.to.field||o.to.replace?'review:'+o.id:'',updates.length?o.id:undefined),...old.slice(0,23)]);
     done(upcoming.adopted[o.id]);
     if(updates.length)await sync(o.id);
     else if(!o.to.field&&!o.to.replace)toast(o.to.existing?'已更新原表，可撤销':'已写入正文，可直接修改',{noteId:note.id});
   },options.onError);
 }
 function roll(forward=false,withProgress=false){
   const entry=(forward?redo:undo)[0];
   if(!entry||busy.current)return;
   return exclusive(async()=>{
     await flush();
     const old=current.current;
     if(withProgress&&entry.delivery){
       source.current=await withdrawWriting(api,source.current,entry.delivery);
       await refreshProjects();
     }
     const next=entry.paper;
     const saved=await saveWriting(source.current,next,crypto.randomUUID());
     source.current=saved;current.current=next;display(next);warn('');typing.current.field='';
     const reverse=snapshot(old,entry.title,'');
     if(forward){remember(u=>[reverse,...u]);future(v=>v.slice(1))}
     else{future(v=>[reverse,...v]);remember(u=>u.slice(1))}
     toast((forward?'已重做 · ':'已撤销 · ')+entry.title+(withProgress?'，已撤回进展':''),{noteId:note.id});
   });
 }
 return {paper,readingPreview,undo,redo,current,source,fault,locked,hasEdits:()=>edited.current,modifiedAt:typing,modify,changePaper,appendReply,flush,paste,apply,roll,exclusive,sync};
}
