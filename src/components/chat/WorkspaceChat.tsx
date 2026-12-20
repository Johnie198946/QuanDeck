import {useEffect,useLayoutEffect,useMemo,useRef,useState,type ReactNode} from 'react';
import {type ChatTurn,type Citation,type Origin,type Proposal,type Target,type ToolCall,toolGroups,toolLabels,settingsSections} from '../../data/chat/catalog';
import {hasSecret,clean} from '../../data/chat/privacy';
import {matchingTools,noteTools,projectTools} from '../../data/chat/commands';
import type {WorkspaceTarget} from '../../data/workspaceQuestion';
import type {Snapshot} from '../../data/types';
import {desktopHost} from '../../integration/desktop';
import {answerWorkspace,type TurnInput} from '../../state/workspaceChat';
import {commitSettings,proposalGroup} from '../../state/chatSettings';
import type {SavedAction} from '../../state/chatActions';
import {useWorkdeck} from '../../state/WorkdeckContext';
import {Icon,type IconName} from '../ui/Icon';
import {PromptButton} from '../ui/ai/PromptButton';
import {PromptField} from '../ui/ai/PromptField';
import {DialogCloseButton,ModalDialog} from '../ui/ModalDialog';
import {QuanDeckMark} from '../brand/QuanDeckLogo';
import {ChatContext,type ChatLauncher} from './context';
import {ChatAction,destinations,type ActionRequest} from './ChatAction';
import {ChatTurnView,type TurnHandlers} from './ChatTurnView';
import './workspace-chat.css';

const starters:[IconName,string,string][]=[
  ['chart','总结本周工作','总结本周的工作，列出已完成、受阻和下一步'],
  ['bookmark','找以前的做法','参考我以前做过的项目和笔记，为新工作找可复用的做法'],
  ['map','参考过往行程','根据以前的旅行记录和收藏，为下一次旅行提供参考'],
  ['user','查看与调整设置','查看我的设置'],
];
const issue=(e:unknown)=>e instanceof Error?clean(e.message):'未能完成，请重试。';
type Props={currentProject?:string;projects:Snapshot[];children:ReactNode;openSource:(target:WorkspaceTarget)=>void;navigate:(call:ToolCall)=>void};
type Follow={turn:ChatTurn;rows:Citation[]};
type Scope={through:number;selected?:string;rows?:Citation[];page?:TurnInput['page'];localOnly:boolean};

function Catalog({run}:{run:(call:ToolCall)=>void}){
  const [keyword,search]=useState('');
  const list=useRef<HTMLDivElement>(null);
  const matches=matchingTools(keyword);
  return <div className="qchat-catalog" id="qchat-tools" ref={list}>
    <div className="qchat-find">
      <input type="search" autoFocus aria-label="查找功能" placeholder="查找功能，例如周报、航班、地图…" value={keyword}
        onChange={e=>{search(e.target.value);list.current?.scrollTo({top:0})}}
        onKeyDown={e=>{
          if(e.key==='Escape'&&keyword){e.stopPropagation();e.preventDefault();search('')}
          if(e.key==='Enter'&&!e.nativeEvent.isComposing&&matches.size===1){
            e.preventDefault();run({tool:[...matches][0]});
          }
        }}/>
    </div>
    {!matches.size&&<p className="qchat-warning">没找到对应功能。可以在下方直接说想做什么。</p>}
    {toolGroups.map(group=>{
      const tools=group.tools.filter(t=>matches.has(t));
      return !!tools.length&&<section key={group.label}><h2>{group.label}</h2><div>
        {tools.map(tool=><button key={tool} type="button" onClick={()=>run({tool})}>{toolLabels[tool]}</button>)}
      </div></section>;
    })}
  </div>;
}

export function WorkspaceChatProvider({currentProject,projects,children,openSource,navigate}:Props){
  const {api,snap,refreshProjects}=useWorkdeck();
  const host=desktopHost();
  const [opened,show]=useState(false),[tools,showTools]=useState(false);
  const [turns,render]=useState<ChatTurn[]>([]),[draft,edit]=useState(''),[stage,updateStage]=useState('');
  const [follow,focusOn]=useState<Follow>(),[origin,setOrigin]=useState<Origin>();
  const [action,setAction]=useState<ActionRequest>(),[localOnly,local]=useState(false);
  const [busy,wait]=useState(false);
  const input=useRef<HTMLTextAreaElement>(null),view=useRef<HTMLDivElement>(null);
  const pending=useRef<AbortController>(undefined),applying=useRef(new Set<string>());
  const jump=useRef(true);
  const currentNote=useRef<Origin>(undefined);
  const defaultScope=()=>currentNote.current||(currentProject?{projectId:currentProject}:undefined);
  const requests=useRef(new Map<string,Scope>());
  function update(id:string,patch:(turn:ChatTurn)=>Partial<ChatTurn>){
    render(items=>items.map(t=>t.id===id?{...t,...patch(t)}:t));
  }
  function push(turn:ChatTurn){
    jump.current=true;
    render(list=>[...list,turn]);
  }
  function open(ctx?:Origin){
    show(true);showTools(false);setOrigin(ctx||defaultScope());
    if(ctx?.section&&!draft.trim())edit('查看'+settingsSections.find(s=>s.id===ctx.section)!.label+'设置');
  }
  function stop(){
    pending.current?.abort();
  }
  const focus=()=>requestAnimationFrame(()=>input.current?.focus({preventScroll:true}));
  function close(){
    show(false);setAction(undefined);showTools(false);
  }
  function reset(){
    if(pending.current||applying.current.size)return;
    requests.current.clear();
    render([]);edit('');setOrigin(defaultScope());focusOn(undefined);showTools(false);updateStage('');focus();
  }
  async function send(text:string,opts:{origin?:Origin;follow?:Follow;page?:TurnInput['page'];clear?:boolean;retry?:Scope}={}){
    const raw=text.trim();
    if(!raw)return;
    if(pending.current){if(!hasSecret(raw))edit(raw);return}
    const id=crypto.randomUUID(),controller=new AbortController();
    // A retry uses the same selection and earlier conversation, even after newer turns.
    const scope=opts.retry||{through:turns.length,selected:opts.follow?.turn.id,rows:opts.follow?.rows,page:opts.page,localOnly};
    const earlier=turns.slice(0,scope.through);
    const previous=earlier.find(t=>t.id===scope.selected);
    const prior=previous?[...earlier.filter(t=>t.id!==previous.id),previous]:earlier;
    requests.current.set(id,scope);
    const question=hasSecret(raw)?'已隐藏可能包含凭据的消息':raw;
    pending.current=controller;wait(true);showTools(false);updateStage('读取本机记录');
    if(opts.clear)edit('');
    if(opts.follow)focusOn(undefined);
    push({id,question,origin:opts.origin});
    try{
      const reply=await answerWorkspace({api,snap,host},{text:raw,prior,origin:opts.origin,signal:controller.signal,
        stage:state=>{if(!controller.signal.aborted)updateStage(state)},localOnly:localOnly||scope.localOnly,focus:scope.rows,page:scope.page});
      controller.signal.throwIfAborted();
      update(id,()=>({reply}));
    }catch(e){
      update(id,()=>controller.signal.aborted?{stopped:true}:{error:issue(e)});
    }finally{
      if(pending.current===controller){pending.current=undefined;wait(false)}
    }
  }
  const launch=useRef<Omit<ChatLauncher,'showNote'>>({open,ask:()=>{}});
  launch.current={open,ask:(text,ctx)=>{open(ctx);focusOn(undefined);void send(text,{origin:ctx})}};
  const launcher=useMemo<ChatLauncher>(()=>({
    open:ctx=>launch.current.open(ctx),ask:(q,ctx)=>launch.current.ask(q,ctx),
    showNote:ctx=>{
      currentNote.current=ctx;
      return ()=>{if(currentNote.current===ctx)currentNote.current=undefined};
    },
  }),[]);
  useEffect(()=>{
    const keys=(event:KeyboardEvent)=>{
      if(event.key.toLowerCase()!=='j'||!(event.metaKey||event.ctrlKey)||event.altKey||event.shiftKey||event.isComposing||event.defaultPrevented)return;
      if(document.querySelector('dialog[open]'))return;
      event.preventDefault();launcher.open();
    };
    window.addEventListener('keydown',keys);
    return ()=>{window.removeEventListener('keydown',keys);pending.current?.abort()};
  },[launcher]);
  useLayoutEffect(()=>{
    const el=view.current;
    if(!el||!opened||tools)return;
    if(jump.current||busy){
      el.scrollTop=el.scrollHeight;jump.current=false;
    }else if(turns.length){
      const last=el.lastElementChild as HTMLElement|null;
      if(last&&last.offsetTop>=el.scrollTop+el.clientHeight-150)
        el.scrollTop=Math.min(el.scrollHeight-el.clientHeight,last.offsetTop);
    }
  },[opened,turns,tools,busy]);
  function navigateFromChat(call:ToolCall){close();navigate(call)}
  function go(target:Target){
    if(target.page==='settings')return run({tool:target.section});
    if(target.page==='tool')return run(target);
    close();openSource(target);
  }
  function run(call:ToolCall,turn?:ChatTurn){
    showTools(false);
    if(destinations.includes(call.tool)){navigateFromChat(call);return}
    const context=turn?undefined:origin;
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
    if(action?.turn)update(action.turn,t=>({completed:[...t.completed||[],action.call.tool]}));
    setAction(undefined);
    push({id:crypto.randomUUID(),question:'',confirmation});focus();
  }
  async function review(turn:ChatTurn,changes:Proposal[],apply:boolean){
    const key=proposalGroup(changes[0]),token=turn.id+key;
    if(applying.current.has(token))return;
    applying.current.add(token);
    function state(message:string){update(turn.id,t=>({review:{...t.review,[key]:message}}))}
    try{
      if(!apply)return state('已取消');
      await commitSettings({api,snap,host},changes);
      state('已保存');
      if(key==='defaultAgent')await refreshProjects().catch(()=>{});
    }catch(e){state(issue(e))}finally{applying.current.delete(token)}
  }
  function choose(turn:ChatTurn,rows:Citation[]){focusOn({turn,rows});focus()}
  // Keep the transcript stable while the user types, without capturing an old project or mode.
  const actions:TurnHandlers={run,go,select:choose,review,
    retry:turn=>void send(turn.question,{origin:turn.origin,retry:requests.current.get(turn.id)}),
    more:turn=>void send('继续查看来源',{page:{query:turn.reply!.query!,offset:(turn.reply!.offset||0)+turn.reply!.citations.length}})};
  const active=useRef(actions);
  active.current=actions;
  const handlers=useMemo<TurnHandlers>(()=>({
    run:(call,turn)=>active.current.run(call,turn),go:target=>active.current.go(target),
    retry:turn=>active.current.retry(turn),more:turn=>active.current.more(turn),
    select:(turn,rows)=>active.current.select(turn,rows),
    review:(turn,changes,apply)=>active.current.review(turn,changes,apply),
  }),[]);
  const submit=()=>{if(!pending.current)void send(draft,{origin,follow,clear:true})};
  const onlyLocal=localOnly||!host?.askWorkspaceChat;
  return <ChatContext.Provider value={launcher}>
    {children}
    {opened&&<ModalDialog className="qchat" aria-label="QuanDeck Chat" onDismiss={close} dismissOnBackdrop initialFocus="textarea"
      onKeyDown={e=>{if(e.key==='Escape'&&tools){e.preventDefault();showTools(false);focus()}}}>
      <header className="qchat-header">
        <QuanDeckMark size={23}/><h1>Chat</h1>
        <button type="button" className="qchat-new" disabled={!turns.length||busy} onClick={reset} title="清空当前对话"><Icon name="plus" size={15}/>新对话</button>
        <DialogCloseButton label="关闭 Chat" onClick={close} className="qchat-icon"/>
      </header>
      {tools?<Catalog run={run}/>:<div className="qchat-feed" ref={view} role="log" aria-label="本次对话" aria-live="polite">
        {!turns.length&&<div className="qchat-start">
          <h2>想先做什么？</h2>
          <p>可以查笔记、项目和日程，也可以直接说想改哪项设置。</p>
          <div>{starters.map(([icon,label,text])=><button type="button" key={label} onClick={()=>void send(text,{origin})}>
            <Icon name={icon} size={18}/><span>{label}</span><Icon name="diagonal-arrow" size={15}/>
          </button>)}</div>
        </div>}
        {turns.map(t=><ChatTurnView key={t.id} turn={t} stage={t.reply?'':stage} busy={busy} {...handlers}/>)}
      </div>}
      <footer className="qchat-compose">
        <div data-slot="prompt-box" className="qchat-box">
          {follow&&<button type="button" className="qchat-focus" aria-label="取消限定来源" onClick={()=>focusOn(undefined)}>
            <Icon name="bookmark" size={14}/><span>{follow.rows.length===1?follow.rows[0].title:follow.rows.length+' 条来源'}</span><Icon name="close" size={13}/>
          </button>}
          <PromptField ref={input} rows={1} value={draft} aria-label="发消息给 Chat" placeholder={follow?'就选中的记录继续问…':'问一件事，或说出你想做的操作…'}
            maxLength={24000} onChange={e=>edit(e.target.value)} onKeyDown={e=>{
              if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing&&e.keyCode!==229){
                e.preventDefault();if(!e.repeat)submit();
              }
            }}/>
          <div className="qchat-controls">
            <button className="qchat-tools" type="button" aria-expanded={tools} aria-controls={tools?'qchat-tools':undefined}
              onClick={()=>showTools(!tools)}><Icon name={tools?'close':'grid'} size={16}/>全部功能</button>
            {host?.askWorkspaceChat?<button type="button" className="qchat-mode" aria-label="仅使用本机记录" aria-pressed={localOnly} disabled={busy}
              title={onlyLocal?'点击允许默认 Agent 协助':'点击切换为仅查本机'} onClick={()=>local(v=>!v)}>{onlyLocal?'仅本机':'默认 Agent'}<Icon name="chevron-down" size={13}/></button>:
              <span className="qchat-mode">仅本机</span>}
            <PromptButton className="qr-primary-action" type="button" aria-label={busy?'停止回答':'发送消息'} disabled={!busy&&!draft.trim()} stopping={busy} onClick={busy?stop:submit}/>
          </div>
        </div>
        <small>{onlyLocal?'本轮只使用本机记录。':'回答时会将问题和相关摘要交给默认 Agent。'}更改前会请你确认。</small>
      </footer>
    </ModalDialog>}
    {opened&&action&&<ChatAction key={action.id} request={action} projects={projects} close={()=>setAction(undefined)}
      localOnly={onlyLocal} navigate={navigateFromChat} saved={saved} go={go}
      change={call=>setAction({...action,call,id:crypto.randomUUID()})}/>}
  </ChatContext.Provider>;
}
