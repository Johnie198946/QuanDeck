import {createContext,useContext,useEffect,useLayoutEffect,useMemo,useRef,useState,useSyncExternalStore,type ReactNode,type RefObject} from 'react';
import type {ChatTurn,Origin,Target,ToolCall} from '../../data/chat/catalog';
import type {ChatChannel} from '../../data/chat/channels';
import {type ConversationArea,capabilities,noteTools,projectTools,requiresLocalHandling,workspaceIntent} from '../../data/chat/commands';
import type {WorkspaceTarget} from '../../data/workspaceQuestion';
import type {Snapshot} from '../../data/types';
import {desktopHost} from '../../integration/desktop';
import {assistantThread,type AssistantThread} from '../../state/assistantThread';
import type {SavedAction} from '../../state/chatActions';
import {useWorkdeck} from '../../state/WorkdeckContext';
import {Icon} from '../ui/Icon';
import {ChatAction,destinations,type ActionRequest} from './ChatAction';
import {ChatTurnView,type TurnHandlers} from './ChatTurnView';
import './workspace-chat.css';

type Props={projects:Snapshot[];children:ReactNode;openSource:(target:WorkspaceTarget)=>void;navigate:(call:ToolCall)=>void};
const Workspace=createContext<(Omit<Props,'children'>&{sessions:Map<string,AssistantThread>})|undefined>(undefined);

export function WorkspaceAssistantProvider({projects,children,openSource,navigate}:Props){
  const sessions=useMemo(()=>new Map<string,AssistantThread>(),[]);
  useEffect(()=>()=>{for(const t of sessions.values())t.stop();},[sessions]);
  return <Workspace.Provider value={{projects,openSource,navigate,sessions}}>{children}</Workspace.Provider>;
}

type Options={
  id:string;area:ConversationArea;origin?:Origin;
  field?:RefObject<HTMLElement|null>;anchors?:string[];
};
export type Assistant=ReturnType<typeof useWorkspaceAssistant>;
// A capture opens its new note before the conversation has mounted. Put an
// explicit local lookup into that same transient thread, never into the writer.
export function useLocalNoteQuery(){
  const owner=useContext(Workspace);
  const {api,snap}=useWorkdeck();
  return (text:string)=>{
    if(!requiresLocalHandling(text))return;
    const intent=workspaceIntent(text,'note',false);
    if(!intent?.localOnly)return;
    if(!owner)return null;
    return (noteId:string,projectId?:string)=>{
      const thread=assistantThread();
      owner.sessions.set('note:'+noteId,thread);
      void thread.send({api,snap,host:desktopHost()},intent.text,{origin:{noteId,projectId},localOnly:true});
    };
  };
}
export function useWorkspaceAssistant({id,area,origin,field,anchors=[]}:Options){
  const owner=useContext(Workspace);
  const {api,snap,refreshProjects}=useWorkdeck();
  const host=desktopHost(),ctx={api,snap,host};
  const projects=owner?.projects||[];
  const {sessions}=owner||{};
  const thread=useMemo(()=>{
    const session=sessions?.get(id)||assistantThread();
    sessions?.set(id,session);
    return session;
  },[id,sessions]);
  const {turns,stage,busy,follow}=useSyncExternalStore(thread.subscribe,thread.get,thread.get);
  const after=anchors.at(-1);
  const [request,setAction]=useState<ActionRequest>();
  const action=request&&(!request.turn||turns.some(t=>t.id===request.turn))?request:undefined;
  const focus=()=>requestAnimationFrame(()=>field?.current?.focus({preventScroll:true}));
  const navigate=(call:ToolCall)=>owner?.navigate(call);
  const openSource=(target:WorkspaceTarget)=>owner?.openSource(target);
  function resolve(text:string,channel?:ChatChannel){
    if(!owner||!text.trim())return;
    const previous=[...turns].reverse().find(t=>t.after===after&&t.reply);
    return workspaceIntent(text,area,!!follow,previous,thread.local(previous?.id),channel);
  }
  function ask(text:string,context?:string,channel?:ChatChannel){
    if(thread.get().busy)return false;
    const intent=resolve(text,channel);
    if(!intent)return false;
    void thread.send(ctx,intent.text,{after,origin,localOnly:intent.localOnly,context,channel});
    return true;
  }
  function navigateFromChat(call:ToolCall){setAction(undefined);navigate(call)}
  function go(target:Target){
    if(target.page==='settings')return run({tool:target.section});
    if(target.page==='tool')return run(target);
    setAction(undefined);openSource(target);
  }
  function run(call:ToolCall,turn?:ChatTurn){
    if(destinations.includes(call.tool)){navigateFromChat(call);return}
    // A named target that could not be resolved must remain unselected.
    const context=turn&&!capabilities.test(turn.question)?undefined:turn?.origin||origin;
    const scoped={...call};
    if(context?.noteId&&!call.noteId&&noteTools.includes(call.tool))scoped.noteId=context.noteId;
    if(context?.projectId&&!call.projectId&&projectTools.includes(call.tool))scoped.projectId=context.projectId;
    if(scoped.tool==='taskDetail'&&scoped.projectId&&scoped.taskId&&projects.some(s=>s.project.id===scoped.projectId&&s.tasks[scoped.taskId!])){
      go({page:'projects',id:scoped.projectId,taskId:scoped.taskId,itemId:scoped.itemId});return;
    }
    if(scoped.tool==='viewNote'&&scoped.noteId){go({page:'notes',id:scoped.noteId});return}
    if(['materials','outcome','planning','discussion'].includes(scoped.tool)&&scoped.projectId&&projects.some(s=>s.project.id===scoped.projectId)){
      navigateFromChat(scoped);return;
    }
    setAction({call:scoped,id:crypto.randomUUID(),turn:turn?.id,references:turn?.reply?.citations||follow?.rows});
  }
  function saved(confirmation:SavedAction){
    if(action?.turn)thread.update(action.turn,t=>({completed:[...t.completed||[],action.call.tool]}));
    setAction(undefined);
    thread.push({id:crypto.randomUUID(),question:'',after,confirmation});focus();
  }

  const actions:TurnHandlers={run,go,
    select:(turn,rows)=>{thread.select({turn,rows});focus()},
    review:(turn,changes,apply)=>thread.review(ctx,turn,changes,apply,refreshProjects),
    retry:turn=>void thread.send(ctx,turn.question,{after,origin:turn.origin,retry:turn}),
    more:turn=>void thread.send(ctx,'继续查看来源',{after,origin:turn.origin,localOnly:thread.local(turn.id),
      page:{query:turn.reply!.query!,offset:(turn.reply!.offset||0)+turn.reply!.citations.length}})};
  const active=useRef(actions);
  active.current=actions;
  const handlers=useMemo<TurnHandlers>(()=>({
    run:(call,turn)=>active.current.run(call,turn),go:target=>active.current.go(target),
    retry:turn=>active.current.retry(turn),more:turn=>active.current.more(turn),
    select:(turn,rows)=>active.current.select(turn,rows),
    review:(turn,changes,apply)=>active.current.review(turn,changes,apply),
  }),[]);

  // Anchor each reply after the native message that preceded it, including on return.
  const groups=useMemo(()=>{
    const keys=new Set(anchors),items=new Map<string|undefined,ChatTurn[]>();
    for(const t of turns){
      const key=t.after&&keys.has(t.after)?t.after:undefined;
      const group=items.get(key)||[];
      group.push(t);
      items.set(key,group);
    }
    return items;
  },[anchors,turns]);
  function renderAfter(key?:string){
    const group=groups.get(key);
    return group&&<div className="qchat-inline" data-current={key===after||undefined} aria-live="polite">
      {group.map(t=><ChatTurnView key={t.id} turn={t} stage={t.reply?'':stage} busy={busy} {...handlers}/>)}
    </div>;
  }
  const controls=<>
    {follow&&<button type="button" className="qchat-focus" aria-label="取消限定来源" onClick={()=>{thread.select();focus()}}>
      <Icon name="bookmark" size={14}/><span>{follow.rows.length===1?follow.rows[0].title:follow.rows.length+' 条来源'}</span><Icon name="close" size={13}/>
    </button>}
    {action&&<ChatAction key={action.id} request={action} projects={projects} close={()=>setAction(undefined)}
      localOnly={thread.local(action.turn)||!host?.askWorkspaceChat} navigate={navigateFromChat} saved={saved} go={go}
      change={call=>setAction({...action,call,id:crypto.randomUUID()})}/>}
  </>;
  return {ask,requiresLocalHandling,handles:(text:string)=>!!resolve(text),busy,turns,renderAfter,controls,actionOpen:!!action,stop:thread.stop,clear:()=>{thread.clear();focus()}};
}

// A complete answer often arrives in one frame. Start with the question, instead
// of jumping past the entire answer to its last line. Hosts still own scroll intent.
export function revealLatest(box:HTMLElement){
  const turn=box.querySelector<HTMLElement>('.qchat-inline[data-current] > .qchat-turn:last-child');
  if(turn&&turn.offsetHeight>box.clientHeight-30){
    box.scrollTop+=turn.getBoundingClientRect().top-box.getBoundingClientRect().top-10;
  }else box.scrollTop=box.scrollHeight;
}

// Capture and feedback fields have no history list of their own. Keep the answer
// in normal flow, alongside the very same field that submitted the request.
export function InlineAnswers({assistant,stop=true}:{assistant:Assistant;stop?:boolean}){
  const list=useRef<HTMLDivElement>(null);
  const {turns,busy}=assistant;
  const newest=turns.at(-1);
  const readingEarlier=useRef(false);
  useLayoutEffect(()=>{readingEarlier.current=false},[newest?.id]);
  useLayoutEffect(()=>{
    const box=list.current;
    if(!box||!newest||readingEarlier.current)return;
    revealLatest(box);
    let previous=box.scrollTop;
    const scroll=()=>{
      if(box.scrollTop<previous-1)readingEarlier.current=true;
      if(box.scrollHeight-box.clientHeight-box.scrollTop<14)readingEarlier.current=false;
      previous=box.scrollTop;
    };
    box.addEventListener('scroll',scroll,{passive:true});
    return ()=>box.removeEventListener('scroll',scroll);
  },[newest?.id,newest?.reply,newest?.error,newest?.stopped]);
  return <>
    {!!turns.length&&<div className="qchat-results">
      <div ref={list} className="qchat-scroll">{assistant.renderAfter()}</div>
      {(!busy||stop)&&<button type="button" className="qchat-icon" onClick={busy?assistant.stop:assistant.clear}
        aria-label={busy?'停止回答':'清除本次问答'} title={busy?'停止回答':'清除本次问答'}>
        <Icon name={busy?'pause':'close'} size={15}/>
      </button>}
    </div>}
    {assistant.controls}
  </>;
}
