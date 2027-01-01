import {ProjectLinkButton} from '../../../src/components/ui/ProjectLinkButton';
import {PageBookContext,useNotePages} from '../studio/useNotePages';
import {PageSurface} from '../studio/NotePages';
import {PageDialogs} from '../studio/PageDialogs';
import {ChatAgentScope,useStudioRecipient} from '../../../src/components/chat/ChatAgent';
import {scheduleNoteProjects} from '../../../src/data/projections/scheduleNoteProjects';
import {useConversationEntry} from '../../../src/components/chat/ConversationAccess';
import {noteEntry} from '../../../src/data/temporaryConversation';
import {useChatDraft} from './useChatDraft';
import { effectsReduced } from '../../../src/components/ui/useReducedEffects';
import {currentProduction} from '../../../src/data/workProduction';
import {ResearchOutline} from './ResearchOutline';
import {EditionReader} from '../studio/EditionReader';
import {outlineReview,type ResearchCommand} from '../../../src/data/researchOutline';
import {ProductionBar} from './ProductionBar';
import {FollowContext} from './FollowContext';
import {FollowStatus,useFollowPanel} from './NoteFollow';
import {PrepareTask,type Prepare} from './PrepareTask';
import {WorkTracking} from './WorkTracking';
import {WorkArrangementDialog} from './WorkArrangementDialog';
import {suggestsWork} from '../../../src/data/workBrief';
import {isLocalOnly,requiresLocalHandling} from '../../../src/data/chat/commands';
import {asksProjectMemory} from '../../../src/data/chat/query';
import {writingSources} from '../../../src/state/workspaceChat';
import {useWorkspaceRequest} from '../../../src/components/chat/WorkspaceAssistant';
import {startsTrip,studioInput,studioIntent} from '../../../src/data/studioIntents';
import {channelEdition,channelSwitch,usesPriorMaterial} from '../../../src/data/chat/channels';
import {DocumentImpact} from '../DocumentImpact';
import {FormatPane,type FormatSource} from '../studio/FormatPane';
import {NoteSidebar,useNoteSidebar} from '../studio/StudioInspector';
import {checkReference,referenceContext,type NoteReference} from '../../../src/data/noteDiscussion';
import {useCallback,useEffect,useLayoutEffect,useMemo,useRef,useState,useSyncExternalStore,type CSSProperties} from 'react';
import {useWorkdeck} from '../../../src/state/WorkdeckContext';
import type {KnowledgeNote} from '../../../src/data/knowledgeNotes';
import {editStudio,linkStudioProject,studioJob,submitStudio,watchStudio} from '../../../src/data/studioStore';
import {readingStamp,readingChange} from '../../../src/data/noteReading';
import {blockAtLine,markAt,paperText,readWorkBlock,splitParagraph} from '../../../src/data/workPaper';
import {appendSelectedProgress,changeWork,manualProgress,type ProgressEntry} from '../../../src/data/workStore';
import {progressCommand,progressText} from '../../../src/data/studioCapture';
import {generalReview,validateRemarks} from '../../../src/data/workEditions';
import {scopeKey,type WorkAction} from '../../../src/data/workNote';
import {requestWork,turnOffer} from '../../../src/data/workRequest';
import {arrangedTasks,assignmentChanges,writingDirectory} from '../../../src/data/projections/workWriting';
import {readableDocument} from '../../../src/data/documentText';
import {SentenceMaker} from '../../../src/components/knowledge/SentenceMaker';
import {AddMaterial} from '../studio/AddMaterial';
import {block,blockName,type Note,type Block,type Offer,type Quote,type WorkLink,type WorkReference} from './model';
import {Btn,I,type DialogType} from './common';
import {failedNoteTurn,missedContinuation} from '../../../src/data/noteContinuation';
import {Chat,Pinned,retryDraft,type ChatDraft} from './Chat';
import {pasteQuestion,type NotePaste} from '../../../src/data/notePaste';
import {Paper,focusBlock,type WorkView} from './Paper';
import {useWriting} from './useWriting';
import {Projects,message,type Membership} from './Projects';
import {Organize,type OutputType} from './Organize';
import {progressOccurrences} from '../../../src/data/projections/progressTargets';
import {WorkDialogs} from './WorkDialogs';
import {NoteProgress,type ProgressDraft} from './NoteProgress';
import {Publication} from './Publication';
import './worknote.css';

type Tools={backLabel?:string;openNote:(id:string)=>void;progressId?:string;note:KnowledgeNote;back:()=>void;formatting:FormatSource;notes:KnowledgeNote[]};

export function WorkWorkspace({note,notes,openNote,back,backLabel,formatting,progressId}:Tools){
 const {api,projectSnapshots,refreshProjects,toast,snap}=useWorkdeck();
 const prepareQuestion=useWorkspaceRequest();
 const dir=useMemo(()=>writingDirectory(projectSnapshots,notes,note.id),[projectSnapshots,notes,note.id]);
 const occurrences=useMemo(()=>progressOccurrences(projectSnapshots,notes),[projectSnapshots,notes]);
 const {tasks}=dir;
 const studio=note.studio!,info=studio.work!,owner=dir.projects.find(p=>p.id===scopeKey(info.owner));
 const recipient=useStudioRecipient(note.id,studio,snap.defaultAgent);
 const agentConnectionId=recipient.connection,agentAutomatic=recipient.reset;
 const plan=currentProduction(info);
 const reviewOutline=useMemo(()=>outlineReview(note),[note]);
 const job=useSyncExternalStore(watchStudio,()=>studioJob(note.id));
 const w=useWriting(note),{paper,readingPreview,undo,redo,modify,locked}=w;
 const drafts=useChatDraft(note.id);
 const {read:readDraft,update,initial}=drafts;
 const marks=useSyncExternalStore(drafts.subscribe,drafts.marks);
 const [publication,previewFile]=useState<KnowledgeNote>();
 const [chosenOutput,chooseOutput]=useState<OutputType>();
 const travelQuestion=info.travelQuestion;
 const output=travelQuestion?'travel':chosenOutput;
 const [arrangement,arrange]=useState<{request:string;source:KnowledgeNote;draft?:ChatDraft}>();
 const [tracking,track]=useState(false);
 const [progress,setProgress]=useState<(ProgressDraft&{source?:ChatDraft;separate?:boolean})>();
 const [cursor,point]=useState(paper.blocks.at(-1)?.id||'');
 const [focus,fullscreen]=useState(false),[solo,collapse]=useState(false),[showChat,onChat]=useState(!!job||!!initial.remarks?.length);
 const narrow=useMemo(()=>matchMedia('(max-width:800px)'),[]);
 const [compact,setCompact]=useState(narrow.matches);
 useLayoutEffect(()=>{
   const update=()=>{setCompact(narrow.matches);if(narrow.matches&&!ref.current?.querySelector('dialog[open]'))onChat(!!studioJob(note.id))};
   narrow.addEventListener('change',update);
   return ()=>narrow.removeEventListener('change',update);
 },[narrow,note.id]);
 const [format,formattingOpen]=useState(!plan&&!reviewOutline&&!paper.edition&&formatting.preferred);
 const [formatAt,locateFormat]=useState<{line:number}>();
 const [width,resize]=useState(0),[dialog,modal]=useState<DialogType>();
 const [chosenView,chooseView]=useState<WorkView>(reviewOutline&&!info.pending?'outline':'body');
 const view=chosenView==='outline'&&!reviewOutline?'body':chosenView;
 const tab=view==='sources';
 const sourceTab=(source:boolean)=>chooseView(source?'sources':'body');
 function showOutline(){formattingOpen(false);onChat(false);chooseView('outline')}
 const seenOutline=useRef(reviewOutline?.id);
 useLayoutEffect(()=>{
   if(seenOutline.current!==reviewOutline?.id&&reviewOutline&&!info.pending)showOutline();
   seenOutline.current=reviewOutline?.id;
 },[reviewOutline?.id]);
 const [receipt,review]=useState<string>();
 const [links,values]=useState<WorkLink[]>([]),[cardText,describe]=useState('');
 const [pending,setPending]=useState<Offer>(),[waiting,notify]=useState('');
 const arrived=useRef(false),last=useRef(''),sent=useRef(0),guard=useRef(false),ref=useRef<HTMLDivElement>(null);
 const pinTurn=studio.turns.find(m=>m.id===info.pin&&m.result);
 const prepare=useRef<Prepare|null>(null);
 const following=useFollowPanel(note,format?formatting.flush:w.flush,locked||!!job);
 // Compute the full document stamp only when a previous reply needs a
 // freshness check. All checks in this render still see the live paper.
 const stamp=useMemo(()=>{
   let value:string|undefined;
   return ()=>value??=readingStamp(paper);
 },[paper]);
 const proposed=pending&&studio.turns.find(t=>t.id===pending.id)?.work;
 const stalePending=proposed?.noteAction?readingChange(proposed,stamp(),info):undefined;
 const n:Note={stamp,stalePending,id:note.id,paper,undo,redo,info,pending,owner:scopeKey(info.owner),project:info.owner,chat:studio.turns,tasks,occurrences,locked};
 const alert=(e:unknown)=>toast(message(e),'error');
 const close=()=>modal(undefined);
 function organize(){
   if(readDraft().remarks?.length){toast('请先发送或移除标记');return}
   chooseOutput(paper.edition?.kind||'study');
 }
 function open(v:DialogType,seed?:string){
   if(v==='cards')describe(seed||readDraft().quote?.range||'');
   review(v==='tasks'?seed:undefined);modal(v);
 }
 const source=(list:WorkLink[])=>{values(list);open('sources')};
 const returnChat=()=>{fullscreen(false);collapse(false);onChat(true)};
 const askFocus=()=>{side.chat();requestAnimationFrame(()=>document.getElementById('work-prompt')?.focus())};
 const revealBlock=(id:string)=>{
   sourceTab(false);onChat(false);
   requestAnimationFrame(()=>{
     const el=id==='title'?ref.current?.querySelector('[data-focus="title"]'):document.getElementById(id==='pending'?id:'b'+id);
     if(!el)return;
     const field=el.matches('[data-field-target]')?el:el.querySelector<HTMLElement>('[data-field-target="applied"]');
     if(field){
       field.scrollIntoView({behavior:effectsReduced()?'instant':'smooth',block:'center',inline:'nearest'});
       if(!effectsReduced())field.animate([{outline:'2px solid currentColor',outlineOffset:'3px'},{outline:'2px solid transparent',outlineOffset:'3px'}],{duration:700});
       return;
     }
     // Land headings inside the same top band the contents tracker reads.
     el.scrollIntoView({behavior:effectsReduced()?'instant':'smooth',block:id==='pending'||el.matches('[data-type=h]')?'start':'center'});
     if(!effectsReduced())el.animate([{backgroundColor:'var(--qd-violet-soft)'},{backgroundColor:'transparent'}],{duration:850});
   });
 };
 const go=(id:string)=>{
   if(!format)return revealBlock(id);
   leave(()=>{formattingOpen(false);locateFormat(undefined);revealBlock(id)});
 };
 const patch=(change:Partial<typeof info>)=>changeWork(note.id,v=>{Object.assign(v,change)});
 function finishOutput(){
   if(travelQuestion)void changeWork(note.id,v=>{if(v.travelQuestion===travelQuestion)delete v.travelQuestion}).catch(alert);
   chooseOutput(undefined);
 }
 const saveProject=async(v:Membership,connections?:import('../../../src/data/projections/noteConnections').ConnectionEdit)=>{
   const flushed=(format&&await formatting.flush())||await w.flush();
   const saved=await linkStudioProject(flushed,v,studio,connections);w.source.current=saved;
   if(connections)toast('已保存笔记关联');
   if(pending?.data.type==='progress'&&scopeKey(v.owner)!==n.owner)setPending({...pending,sync:false});
 };
 const storePreview=(o:Offer,visible:boolean)=>editStudio(note.id,(_,s)=>{
   const turn=s.turns.find(t=>t.id===o.id);
   if(!turn?.work||!s.work||s.work.adopted?.[o.id])return;
   turn.work.offer=o;
   if(visible)s.work.pending=o.id;else if(s.work.pending===o.id)delete s.work.pending;
 });
 function preview(o?:Offer){
   if(locked)return;
   if(pending&&pending.id!==o?.id&&studio.turns.some(t=>t.id===pending.id))void storePreview(pending,false).catch(alert);
   setPending(o);
   if(o){
     last.current=o.id;notify('');
     if(o.id!==pending?.id||o.to.after!==pending.to.after)go('pending');
   }
 }
 const [reviewed,showField]=useState<Offer>();
 const pendingRef=useRef(pending);
 useLayoutEffect(()=>{pendingRef.current=pending},[pending]);
 useEffect(()=>{
   if(!pending||locked||!studio.turns.some(t=>t.id===pending.id)||paper.adopted[pending.id])return;
   const t=window.setTimeout(()=>void storePreview(pending,true).catch(alert),550);
   return ()=>clearTimeout(t);
 },[pending,locked]);
 useEffect(()=>{
   return ()=>{if(pendingRef.current)void storePreview(pendingRef.current,true).catch(alert)};
 },[]);
 const locate=(o:Offer)=>{
   if(n.info.deliveries?.[o.id]&&!n.info.deliveries?.[o.id]?.cancelled)open('tasks');
   else if(n.paper.adopted[o.id]){
     const found=n.paper.adopted[o.id].find(id=>n.paper.blocks.some(b=>b.id===id));
     if(found){showField(o.to.field||o.to.replace?o:undefined);go(found)}else toast('这段内容已移除。可以在版本记录中查看。');
   }else go('pending');
 };
 function apply(){
   if(!pending)return;
   if(stalePending){toast(stalePending+'，请按最新正文重问。');return}
   void w.apply(pending,ids=>{
     showField(pending.to.field||pending.to.replace?pending:undefined);
     setPending(undefined);notify('');pendingRef.current=undefined;
     if(ids.length){point(ids.at(-1)!);go(ids[0])}
   });
 }
 const showNew=()=>{
   const turn=studio.turns.find(t=>t.id===waiting),o=turn&&turnOffer(turn,paper);
   if(o)preview(o);else side.chat();notify('');
 };
 useLayoutEffect(()=>{
   const id=info.pending;
   if(!id||last.current===id||paper.adopted[id])return;
   const turn=studio.turns.find(m=>m.id===id),o=turn&&turnOffer(turn,paper);
   if(!o)return;
   last.current=id;
   if(format||progressId&&!arrived.current||(focus||solo)&&!o.to.replace&&!o.to.field||dialog||progress||tab||sent.current<w.modifiedAt.current.time||!!pending&&pending.id!==o.id){
     notify(id);return;
   }
   setPending(o);go('pending');
 },[info.pending]);
 useLayoutEffect(()=>{
   if(progressId&&!arrived.current){
     arrived.current=true;
     const source=Object.entries(info.deliveries||{}).find(([,d])=>!d.cancelled&&d.updates.some(x=>progressId===x.key||progressId.endsWith(':'+x.key)));
     if(source){
       const quote=source[1].quote;
       const original=quote&&paper.blocks.find(b=>b.id===quote.id&&b.text===quote.before);
       const anchor=original?.id??paper.adopted[source[0]]?.find(id=>paper.blocks.some(b=>b.id===id));
       if(anchor){point(anchor);go(anchor)}
       else open('tasks',source[0]);
     }
   }else if(!info.pending&&!studio.turns.length&&cursor&&paper.blocks.length===1&&!paper.blocks[0].text)focusBlock(cursor,false);
 },[note.id]);
 function edit(b:Block,label?:string){
   showField(undefined);
   const field=document.activeElement?.closest('.paperArea .editable')?.getAttribute('aria-label');
   modify(label?'':'edit-'+b.id+(field&&b.type!=='h'?':'+field:''),p=>({...p,blocks:p.blocks.map(x=>x.id===b.id?b:x)}),label||'编辑'+blockName[b.type]);
 }
 function add(b:Block,split?:number,end?:number){
   const rows=w.current.current.blocks.slice(),index=split===-1?-1:rows.findIndex(b=>b.id===cursor);
   if(index>=0&&split!=null&&split>=0){
    const old=rows[index],pos=Math.min(old.text.length,split);
    if(old.type==='p'||old.type==='h'){
      const {left,right}=splitParagraph(old,pos,end??pos);
      rows[index]={...old,text:left};b.text=right;
    }
   }
   rows.splice(index<0?rows.length:index+1,0,b);
   modify('',p=>({...p,blocks:rows}),'添加'+blockName[b.type]);point(b.id);
   requestAnimationFrame(()=>{if(b.type==='p')focusBlock(b.id);else go(b.id)});
 }
 function remove(b:Block){
   const prev=paper.blocks[paper.blocks.indexOf(b)-1];
   modify('',p=>({...p,blocks:p.blocks.length>1?p.blocks.filter(x=>x.id!==b.id):[block('p','')]}),'移除'+blockName[b.type]);
   point(prev?.id||'');
   const draft=readDraft();
   if(draft.quote?.id===b.id)update({...draft,quote:undefined});
   toast('已移除，可撤销');
   if(prev)requestAnimationFrame(()=>focusBlock(prev.id,false));
 }
 function roll(forward=false){
   const entry=(forward?redo:undo)[0];
   if(!entry)return;
   if(!forward&&entry.delivery&&info.deliveries?.[entry.delivery]&&!info.deliveries[entry.delivery].cancelled){open('confirm');return}
   showField(undefined);void w.roll(forward);
 }
 useEffect(()=>{
   const keys=(e:KeyboardEvent)=>{
    if(e.isComposing||e.defaultPrevented||document.querySelector('dialog[open]'))return;
    if(e.key==='Escape'&&focus){fullscreen(false);return}
    if(!(e.metaKey||e.ctrlKey))return;
    const k=e.key.toLowerCase();
    if(k==='s'){e.preventDefault();void w.flush().then(()=>toast('已存本机'),alert)}
    if(k==='z'&&!format&&!(e.target as HTMLElement)?.closest('textarea,input,.draft,.paperRevision')){e.preventDefault();roll(e.shiftKey)}
   };
   window.addEventListener('keydown',keys);return()=>window.removeEventListener('keydown',keys);
 });
 function refQuote(v:WorkReference){
   preview({id:crypto.randomUUID(),data:block('quote',v.text,{origin:v.title+' · '+v.label}),to:markAt(paper,cursor)});
 }
 function annotate(q:Quote){
   const draft=readDraft();
   const v=[...draft.remarks||[],{quote:q,comment:''}];
   try{validateRemarks(v.map(r=>({...r,comment:r.comment.trim()||'…'})),w.current.current.blocks)}
   catch(e){alert(e);return}
   update({text:draft.text,remarks:v});side.chat();
   requestAnimationFrame(()=>document.getElementById('qd-remark-'+(v.length-1))?.focus());
 }
 function record(seed?:ProgressDraft&{source?:ChatDraft}){
   // Freeze the destination mode at open. A reply can arrive under the dialog.
   setProgress(seed&&{...seed,separate:!!(studioJob(note.id)||pending||info.pending)});
 }
 function finishProgress(){
   if(progress?.source&&readDraft()===progress.source)
     update(progress.quote?{...progress.source,quote:undefined,action:undefined}:{text:''});
   record(undefined);
 }
 async function saveProgress(entry:ProgressEntry,id:string){
   if(!progress||locked)return;
   if(progress.separate){
     const {title}=await appendSelectedProgress(api,entry,id,note.id);
     finishProgress();
     toast('进展已追加到「'+title+'」，正文未改动');
     await refreshProjects().catch(()=>toast('请重新打开项目查看最新进展。','error'));
     return;
   }
   const offer=manualProgress(entry,info.owner,progress.quote);
   if(!format&&!progress.quote)offer.to=markAt(paper,cursor);
   await w.apply(offer,ids=>{
     finishProgress();
     if(format)formattingOpen(false);
     if(ids.length){point(ids[0]);revealBlock(ids[0])}
   },{onError:e=>{throw e},flushLayout:format?formatting.flush:undefined});
 }
 function suggest(s:string,k?:string,q?:Quote){
   if(s==='把这段记为进展'){record({text:k||'',quote:q});return}
   if(q){void send({text:s,quote:q,...k==='rewrite'&&{action:'rewrite'}});return}
   update({...readDraft(),action:k as WorkAction,noteAction:undefined,direct:undefined});askFocus();
 }
 async function send(submitted:ChatDraft,reference?:NoteReference,paste?:NotePaste,clear?:()=>void){
   const last=note.studio?.turns.at(-1);
   const retryMissed=last&&submitted.retryOf===last.id&&missedContinuation(last);
   const fromComposer=submitted===readDraft();
   const plain=fromComposer&&!reference&&!paste&&!submitted.media&&!submitted.direct&&!submitted.channel&&
     !submitted.action&&!submitted.quote&&!submitted.remarks?.length&&!submitted.lens&&!submitted.feedback&&!submitted.guided;
   const failed=plain||retryMissed?failedNoteTurn(note.studio,submitted.text):undefined;
   const prior=failed?.page?.id===book.page?.id?failed:undefined;
   const continuation=prior?{turnId:prior.id,text:submitted.text.trim()}:undefined;
   const d=prior?retryDraft(prior):submitted;
   if(prior)reference=prior.reference;
   const text=d.text.trim()||(d.remarks?.length?generalReview:'');
   const question=paste?pasteQuestion(d.direct?d.text:text,paste.links,paste.images.length):d.direct&&d.media?d.text:text;
   const withMedia=!!(paste||d.media);
   if(guard.current||locked||job||!question)return;
   const retryPage=submitted.retryOf&&studio.turns.find(t=>t.id===submitted.retryOf)?.page;
   if(retryPage&&(retryPage.id!==book.page?.id||retryPage.version!==book.page.version)){
     toast('请回到原页核对新版后再提问。','error');return;
   }
   if(book.page&&!d.direct&&!reference&&!d.quote&&!d.remarks?.length&&!d.lens&&(!d.action||d.action==='talk'&&(!!retryPage||!!prior?.page))&&
     !d.retry&&!d.noteAction&&!requiresLocalHandling(question)&&d.channel!=='travel'){
     guard.current=true;
     try{
       sent.current=Date.now();notify('');side.chat();
       await book.ask(question,{agentConnectionId,agentAutomatic,media:d.media,paste,channel:d.channel,continuation,onSaved:()=>{
         clear?.();if(readDraft()===submitted)update({text:''});
       }});
     }catch(e){alert(e)}finally{guard.current=false}
     return;
   }
   const follow=plain&&!submitted.research&&!prior&&!requiresLocalHandling(question)?studioInput(question,{studio}).follow:undefined;
   if(follow){
     following.controls.start({intent:follow,saved:()=>{if(readDraft()===submitted)update({text:''})}});
     return;
   }
   const simple=!d.remarks?.length&&!d.quote&&!d.action&&!reference;
   const conversational=simple&&!withMedia;
   if(!prior&&!withMedia&&!reference&&!d.remarks?.length&&!d.direct&&!d.channel&&(d.action==='progress'&&fromComposer||
     conversational&&progressCommand(question))){
     record({text:progressText(d.text),quote:d.quote,source:d});return;
   }
   const next=!prior&&conversational&&!d.direct&&channelSwitch(question);
   if(next){update({text:'',channel:next==='auto'?undefined:next});askFocus();return}
   guard.current=true;
   try{
     if(d.noteAction&&withMedia)throw Error('本篇操作只处理文字，请移除附件或清除本篇操作。');
     const formatted=format?await formatting.flush():undefined;
     const saved=formatted||await w.flush();
     const incoming=studioInput(d.text,{studio:saved.studio,selected:d.channel,images:simple?paste?.images:undefined,direct:d.direct});
     if(!prior&&conversational&&!incoming.route.stage&&!d.direct&&!d.channel&&!d.retry&&!info.intake&&!isLocalOnly(question)&&suggestsWork(question)){
       arrange({request:question,source:saved,draft:d});return;
     }
     if(simple&&d.direct===true&&!isLocalOnly(question)){
       sent.current=Date.now();notify('');side.chat();
       await submitStudio(saved,'note',withMedia?question:d.text,undefined,undefined,{agentConnectionId,agentAutomatic,media:d.media,paste,direct:true,explicitDirect:prior?prior.memoryOmitted:true,continuation,onSaved:()=>{
         clear?.();
         if(readDraft()===submitted)update({text:''});
       }});
       return;
     }
     const q=d.quote;
     if(q&&!w.current.current.blocks.some(b=>b.id===q.id&&b.text===q.before))throw Error('原选段已改动，请重新选择。');
     if(reference)checkReference(saved,reference);
     const context=referenceContext([q?.range,...info.refs.map(r=>r.title+' · '+r.text)].filter(Boolean).join('\n'),reference);
     const recall=!prior&&conversational&&!d.channel&&!d.retry&&!!info.owner&&!requiresLocalHandling(question)&&asksProjectMemory(question);
     const workspace=prior||withMedia?undefined:prepareQuestion({area:'note',handoff:!!agentConnectionId,text:d.text,context,channel:d.channel,retry:d.retry,
       retryScope:d.retry?saved.studio?.turns.find(turn=>turn.id===d.retry)?.workspace:undefined,parent:saved.studio?.turns.at(-1)?.id,
       origin:{noteId:saved.id,projectId:info.owner?.project,agentConnectionId},explicitOnly:!!d.noteAction||recall||incoming.reuse||!!reference||!!pending||!!d.remarks?.length||!!d.lens||!!d.action&&d.action!=='talk'});
     if(d.noteAction&&!workspace&&requiresLocalHandling(question))throw Error('请清除本篇操作后再使用本机指令。');
     const route=!prior&&conversational?incoming.route:undefined;
     if(!workspace&&!route?.stage&&route?.channel==='travel'&&startsTrip(question,d.channel)){chooseOutput('travel');return}
     const purpose=d.media?.photoBrief??incoming.purpose;
     const channel=prior?prior.channel:purpose?(purpose==='notes'?undefined:purpose):route?.channel??(d.action||withMedia?d.channel:undefined);
     const full=!workspace&&!plan&&!pending&&route?.mode==='write'&&channelEdition(channel);
     if(full&&!d.retry){chooseOutput(full);return}
     const action=workspace||recall||route?.stage||withMedia&&!d.action&&!q?'talk':route?.mode==='write'?channelEdition(channel):d.action;
     const table=pending?.data.type==='matrix'?pending.data:undefined;
     const paper=formatted&&formatted.revision!==note.revision?undefined:w.current.current;
     const input=requestWork(saved,{...dir,tasks},question,purpose?'talk':action,cursor,q,paper,table,{
       research:d.research,noteAction:workspace?undefined:d.noteAction,referenceChars:reference?referenceContext('',reference).length:0,remarks:d.remarks,lens:d.lens,channel,preview:pending,decision:purpose?{reuse:true}:route?.stage?{reuse:incoming.reuse}:recall?{reuse:false}:d.decision,feedback:d.feedback,guided:d.guided});
     const interpret=prior?prior.interpret:route&&!workspace&&!recall&&!d.lens?
       studioIntent(question,saved.studio,route,d.channel):undefined;
     if(!workspace&&pending){await storePreview(pending,false);setPending(undefined);pendingRef.current=undefined}
     sent.current=Date.now();notify('');side.chat();
     if(plan&&format)formattingOpen(false);
     await submitStudio(saved,'note',input.question,undefined,input,{agentConnectionId,agentAutomatic,continuation,paste,media:d.media,photoBrief:purpose,workspace,reference,channel,interpret,reuse:d.decision?.reuse,
       prepareWork:(action,channel,reuse)=>requestWork(saved,{...dir,tasks},question,action,cursor,undefined,paper,table,
         {channel,preview:pending,decision:{reuse}}),
       sources:prior||withMedia||d.noteAction?undefined:writingSources(api,d.text,info.owner?.project),onSaved:()=>{
       clear?.();
       if(fromComposer){
         if(readDraft()===submitted)update({text:''});
         side.attach(current=>current===reference?undefined:current);
       }
     }});
   }catch(e){
     alert(e);
   }finally{guard.current=false}
 }
 async function requestResearch(command:ResearchCommand){
   if(guard.current||locked||job||pending||info.pending)throw Error('请先处理当前建议或等待本轮回复。');
   guard.current=true;
   try{
     const saved=await w.flush();
     const review=outlineReview(saved);
     const question=command.phase==='write'?'确认第 '+review?.version+' 版研究提纲，按这版提纲生成研究报告正文。':
       command.phase==='revise'?'请按批注修订第 '+review?.version+' 版研究提纲，先给我看修改后的提纲。':
       plan?.brief.requirements||note.studio!.seed||'请重新梳理研究提纲。';
     const input=requestWork(saved,dir,question,'study',undefined,undefined,undefined,undefined,
       {lens:command.phase==='outline'?plan?.brief.lens:review?.lens,research:command,guided:true});
     sent.current=Date.now();notify('');
     await submitStudio(saved,'note',question,undefined,input,{agentConnectionId,agentAutomatic,sources:writingSources(api,plan?.brief.requirements||question,info.owner?.project)});
   }finally{guard.current=false}
 }
 const leave=(fn:()=>void)=>void w.exclusive(async()=>{if(format)await formatting.flush();await w.flush();if(pending)await storePreview(pending,true);fn()});
 const side=useNoteSidebar({formatting,note,editing:format,folded:focus||solo||compact&&!showChat,
   impact:{busy:!!job||locked,dir,hasEdits:format?undefined:w.hasEdits,flush:format?formatting.flush:w.flush,refresh:refs=>saveProject({owner:info.owner,refs}),
     locate:line=>{
       if(format){onChat(false);locateFormat({line:line-1});return}
       const block=blockAtLine(paper.blocks,line-1);
       if(block)go(block.id);
     }},
   revealEditor:compact?()=>onChat(false):undefined,
   reveal:returnChat,edit:()=>leave(()=>formattingOpen(true)),empty:!formatting.hasWork,
   startInChat:!formatting.hasWork||!!job||!!info.pending||!!progressId||!!initial.remarks?.length||!!initial.quote||!!initial.action||!!initial.text.trim()});
 // Keep the paper mounted while choosing passages. The advanced editor
 // registers its own writer only when it is actually in use.
 useLayoutEffect(()=>{
   if(format)return;
   const insert=side.insert;
   insert.current=(body,text,verify)=>w.appendReply(body,text,verify,id=>{point(id);revealBlock(id)});
   return ()=>{insert.current=undefined};
 },[format,side.insert,w.appendReply]);
 const book=useNotePages(note,{enabled:true,flushMain:format?formatting.flush:w.flush,
   showBody:page=>{if(page&&side.selected)side.chat();chooseView('body');if(compact)onChat(false)}});
 useConversationEntry('note',ref,side.chat,side.field,()=>noteEntry(note,recipient.connection));
 const planReading=useCallback((draft:ChatDraft)=>requestWork(
   {...note,title:readingPreview.title,body:paperText(readingPreview.blocks)},{...dir,tasks},
   draft.text.trim(),draft.action,cursor,draft.quote,readingPreview,pending?.data.type==='matrix'?pending.data:undefined,
   {noteAction:draft.noteAction,channel:draft.channel,preview:pending,referenceChars:side.reference?referenceContext('',side.reference).length:0}
 ),[note,readingPreview,dir,tasks,cursor,pending,side.reference]);
 const related=useMemo(()=>arrangedTasks(info,note.id,tasks),[info,note.id,tasks]);
 const hasAssignments=!!info.intake&&!info.intake.pending&&info.intake.project===info.owner?.project;
 const recordTask=(task:typeof tasks[number])=>record({text:'',task});
 const sourceStamp=studio.turns.find(t=>t.id===(job?.id||info.pending))?.work?.assignmentStamp;
 const updates=useMemo(()=>assignmentChanges(sourceStamp,related),[sourceStamp,related]);
 const changed=updates.size>0;
 const calendar=useMemo(()=>scheduleNoteProjects(note,projectSnapshots),[note,projectSnapshots]);
 const ownerName=owner?[owner.group,owner.title].filter(Boolean).join(' / '):calendar?.label||'关联项目';
 const retries=locked?[]:Object.entries(info.deliveries||{}).filter(([,d])=>!d.done&&!d.cancelled);
 return <NoteSidebar.Provider value={side}><PageBookContext.Provider value={book}><PageDialogs/><FollowContext value={following.controls}>{following.dialog}<section className="qds-work qdw-root" aria-label="工作笔记" data-focus={focus||undefined}>
  <div ref={ref} className={'qd-writing app'+(focus?' zen':'')+(solo?' folded':'')+(showChat?' showChat':'')} style={{'--chat':width?width+'px':undefined} as CSSProperties}>
  <div className="work">
   <header className="top">
    {focus?<Btn i="panel" label="退出专注并展开对话" run={returnChat}/>:<button className="crumb" aria-label={backLabel??'帮你记'} title={backLabel??'返回帮你记'} onClick={()=>leave(back)}><I n="chevron-left" size={16}/><span>{backLabel??'帮你记'}</span></button>}
    <I n="chevron-right" size={13}/>
    <ProjectLinkButton className="breadcrumb projectName" project={owner?ownerName:undefined} calendar={calendar}
      missing={!!info.owner&&!owner} open={dialog==='project'} onClick={()=>open('project')}/>
    <WorkTracking note={note} rows={related} updates={updates} disabled={!!job||locked||!!pending||!!info.pending}
      locked={locked} show={hasAssignments&&tracking} view={track}
      openTask={(projectId,taskId)=>formatting.openReceipt({projectId,taskId,originNoteId:note.id})}
      arrange={()=>leave(()=>{const request=w.source.current.studio?.work?.intake?.pending?.request;if(request)arrange({request,source:w.source.current})})}
      organize={()=>chooseOutput('briefing')} record={recordTask}
      ask={d=>{returnChat();void send(d)}}/>
    <FollowStatus note={note} open={following.controls.manage}/>
    <PrepareTask notes={notes} prepare={prepare} flush={format?formatting.flush:w.flush} disabled={locked||!!job}/>
    <DocumentImpact check={side.check} editing={side.editing}/>
    <span className="grow"/>
    {waiting&&<button className="received" onClick={showNew}><I n="message" size={14}/>查看新回复</button>}
    {!!retries.length&&<button className="received" onClick={()=>open('tasks')}>核对同步 · {retries.length}</button>}
    {!plan&&<button className="slim" aria-haspopup="dialog" disabled={!!job||locked} onClick={organize}><I n="ask-ai" size={15}/>整理成<I n="chevron-down" size={13}/></button>}
    {plan&&!focus&&<ProductionBar note={note} tasks={related} working={!!job} waiting={!!waiting} changedInputs={changed} project={owner?.group||owner?.title} disabled={locked||!!job||!!marks?.length}
     pending={!!pending} showOutline={showOutline} inlineReview={!!pending&&!format&&view==='body'&&(!compact||!showChat||solo)} flush={async()=>(format&&await formatting.flush())||await w.flush()}
     changed={saved=>{w.source.current=saved}} ask={d=>{returnChat();void send(d)}} preview={approved=>{chooseView('edition');onChat(false);formattingOpen(false);previewFile(approved)}}
     showReview={()=>{if(waiting)showNew();else go('pending');onChat(false)}}/>}
    <Btn i={focus?'contract':'expand'} label={focus?'退出专注':'专注写作'} run={()=>{fullscreen(!focus);onChat(false)}} size={17}/>
    <Btn ref={side.options.anchor} i="options" label="更多操作" run={()=>open('more')}/>
   </header>
   {w.fault&&<div className="workError" role="alert">{w.fault}<button onClick={()=>void w.flush().catch(alert)}>重新保存</button></div>}
   {!focus&&(format||book.page||showChat&&!solo)&&<div className="mobileTabs"><button aria-pressed={showChat&&!solo} onClick={returnChat}>批注与对话</button><button aria-pressed={!showChat||solo} onClick={()=>onChat(false)}>正文{n.pending&&' · 待插入'}</button></div>}
   <div className="workspace">
    {focus&&pinTurn&&<Pinned m={pinTurn} exit={returnChat} unpin={()=>void patch({pin:undefined}).catch(alert)} link={source}/>}
    <ChatAgentScope value={recipient}><Chat outlineId={reviewOutline?.id} showOutline={showOutline} format={format} project={owner?ownerName:undefined} plan={planReading} prepare={p=>prepare.current?.(p)}
     refresh={m=>{
       const draft=readDraft();
       if(draft.text.trim()||draft.action||draft.quote||draft.remarks?.length){toast('请先处理输入框中的草稿。');return}
       const action=m.work?.noteAction;
       update({text:m.question,noteAction:action,action:action?m.work?.action:undefined});
       side.chat();askFocus();
     }} hidden={focus||solo} n={n} assignments={related} record={recordTask} track={()=>track(true)} changed={changed} go={go} drafts={drafts} hide={()=>collapse(true)} open={open} link={source} preview={preview} locate={locate} job={job} send={send}
     pin={pin=>{void patch({pin}).catch(alert);fullscreen(true);onChat(false);sourceTab(false)}}
     pick={action=>{
       if(readDraft().remarks?.length){toast('请先发送或移除标记');return}
       update({...readDraft(),action,noteAction:undefined,channel:undefined,direct:undefined});askFocus();
     }}
     omit={key=>void saveProject({owner:info.owner,refs:info.refs.filter(a=>a.key!==key)}).catch(alert)}/></ChatAgentScope>
    {!focus&&!solo&&<div className="resizer" role="separator" aria-label="调整对话宽度" aria-orientation="vertical" tabIndex={0} aria-valuemin={280} aria-valuemax={620} aria-valuenow={width||382} onKeyDown={e=>{if(e.key.startsWith('Arrow')){e.preventDefault();resize(Math.max(280,Math.min(620,(width||382)+(e.key==='ArrowLeft'?-25:25))))}}} onDoubleClick={()=>resize(0)}
     onPointerDown={e=>{e.preventDefault();e.currentTarget.setPointerCapture(e.pointerId)}} onPointerMove={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId))resize(Math.max(280,Math.min(innerWidth*.48,620,e.clientX-e.currentTarget.parentElement!.getBoundingClientRect().x)))}}/>}
    <PageSurface>{format?<FormatPane source={formatting} at={formatAt} done={()=>{formattingOpen(false);locateFormat(undefined)}}/>:<Paper changePaper={w.changePaper} writing={!!job} dispatch={quote=>prepare.current?.(undefined,{quote,blocks:paper.blocks})} view={view} revision={note.revision} dirty={w.hasEdits()} reviewed={reviewed} undoField={roll} chooseView={next=>{
      if(next==='edition')leave(()=>chooseView(next));else chooseView(next);
    }} outline={reviewOutline&&<ResearchOutline key={reviewOutline.id} note={note} review={reviewOutline} changed={saved=>{w.source.current=saved}}
      busy={locked||!!job||!!pending||!!info.pending} request={requestResearch}/>}
      edition={(!!plan||!!paper.edition)&&<EditionReader note={note} project={owner?.group||owner?.title} onEdit={()=>go('title')}/>}
      owner={owner} assignments={related} sourceNote={info.sourceNote&&notes.some(m=>m.id===info.sourceNote!.id)?()=>leave(()=>openNote(info.sourceNote!.id)):undefined} annotate={annotate} marks={marks||pending?.changes?.filter(m=>!m.skip)||(job?studio.turns.at(-1)?.work?.remarks:undefined)} format={at=>leave(()=>{locateFormat(at===undefined?undefined:{line:at});formattingOpen(true)})} n={n} cursor={cursor} setCursor={point} open={open} peek={source} pending={preview} apply={apply} edit={edit}
     paste={(at,input)=>void w.paste(at,input,id=>{point(id);requestAnimationFrame(()=>focusBlock(id))})}
     title={t=>modify('title',p=>({...p,title:t}),'修改标题')} add={add} remove={remove} quote={q=>{if(readDraft().remarks?.length){toast('请先发送或移除标记');return}update({...readDraft(),quote:q,direct:undefined});askFocus()}}
     toggle={compact?returnChat:()=>collapse(false)} solo={(compact||solo)&&!focus} go={go} suggest={suggest} message={s=>toast(s)} selectRef={refQuote}/>}</PageSurface>
   </div>
  </div>
  {arrangement&&<WorkArrangementDialog notes={notes} existing={arrangement.source} request={arrangement.request} preset={plan?.brief}
    close={()=>arrange(undefined)} opened={saved=>{
      w.source.current=saved;
      side.chat();
      if(arrangement.draft===readDraft())update({text:''});
      arrange(undefined);
    }}/>}
  {(dialog==='project'||dialog==='references')&&<Projects current={info} source={note} conversation={studio}
    navigate={target=>leave(()=>formatting.openDestination?.(target))}
    references={dialog==='references'} close={close} save={saveProject} skip={note.id}/>}
  <WorkDialogs key={dialog==='tasks'?receipt??'tasks':'general'} receipt={receipt} dialog={dialog} openTask={(projectId,taskId)=>leave(()=>{close();formatting.openReceipt({projectId,taskId,originNoteId:note.id})})} n={n} close={close} open={open} links={links} go={go} roll={roll} saved={note}
   track={hasAssignments?()=>{close();track(true)}:undefined}
   organize={plan?()=>{close();organize()}:undefined} retry={id=>void w.exclusive(()=>w.sync(id))}
   cancelDelivery={id=>void changeWork(note.id,v=>{const d=v.deliveries?.[id];if(d&&!d.done)d.cancelled=true}).catch(alert)}
   withdraw={all=>{close();void w.roll(false,all)}} format={()=>leave(()=>{close();formattingOpen(true)})} suggest={seed=>{close();record({text:'',...seed})}}/>
  {progress&&<NoteProgress notes={notes} noteId={note.id} directory={{...dir,tasks}} rows={occurrences} initial={progress} linkOnly={progress.separate} separate={progress.separate} title={paper.title} owner={info.owner} close={()=>record(undefined)} save={saveProgress}/>}
  </div>
  {publication&&<Publication note={publication} review={{changed:saved=>{w.source.current=saved;if(!saved.studio?.work?.production?.approval)sourceTab(false)},ask:d=>{returnChat();void send(d)}}} project={owner?.group||owner?.title} close={()=>previewFile(undefined)}/>}
  {output&&<Organize kind={output} note={note} clips={output==='travel'&&!usesPriorMaterial(travelQuestion??readDraft().text)?[]:undefined}
    scope={info} text={travelQuestion??readDraft().text} close={()=>{
      if(travelQuestion&&!readDraft().text)update({text:travelQuestion});
      finishOutput();
    }} openNote={openNote}
    flush={async()=>(format&&await formatting.flush())||await w.flush()} sent={()=>{
      if(travelQuestion)finishOutput();
      if(!travelQuestion||!readDraft().text)update({text:''});
      formattingOpen(false);sent.current=Date.now();notify('');setPending(undefined);pendingRef.current=undefined;sourceTab(false);returnChat();
    }}/>}
  {dialog==='cards'&&<SentenceMaker initial={cardText} selection={readDraft().quote?.range} replaceable={false}
    context={[paper.title,readableDocument(note.body).slice(0,1800),...info.refs.map(v=>v.text)].join('\n').slice(0,4000)}
    close={close} insert={async fields=>{add(readWorkBlock(crypto.randomUUID(),fields));await w.flush();update({...readDraft(),quote:undefined})}}/>}
  {dialog==='attachment'&&<AddMaterial existing={studio.clips} close={close} save={c=>{void editStudio(note.id,(_,s)=>{s.clips.push(c)}).catch(alert);close()}}/>}
 </section></FollowContext></PageBookContext.Provider></NoteSidebar.Provider>
}
