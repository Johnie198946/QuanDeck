import {createContext,useContext,useId,useLayoutEffect,useRef,useState,type ReactNode} from 'react';
import type {Snapshot} from '../../data/types';
import type {Studio} from '../../data/travelStudio';
import {studioChatChoice} from '../../data/chat/handoff';
import {tripOwner} from '../../data/tripContinuity';
import {configuredAgentIdentity,useConfiguredAgents} from '../../integration/configuredAgents';
import {dispatchableProfiles} from '../../integration/agentProfiles';
import {desktopHost} from '../../integration/desktop';
import type {ToolId} from '../../integration/contracts';
import {useAgentConnections} from '../projects/useTaskAgents';
import {AgentLogo,type AgentLogoIdentity} from '../ui/AgentLogo';
import {AgentSelect,AUTO_AGENT} from '../ui/AgentSelect';
import {useWorkdeck} from '../../state/WorkdeckContext';
import './chat-agent.css';

type Candidate={id:string;agent:AgentLogoIdentity;tool?:ToolId};
export type ChatRecipient={
  options:Candidate[]; connection?:string; current?:Candidate; select:(value:string)=>void;
  hint:string; automatic?:Candidate; reset?:true;
};

export function useChatRecipient(scope:string,saved?:string,defaultAgent?:string,project=false):ChatRecipient{
  const {snap}=useWorkdeck();
  return useRecipient(scope,{saved,defaultAgent:defaultAgent??snap.defaultAgent,project,agents:snap.agents});
}

// A separate run has no workbench provider. Only an explicit handoff can
// read its project, and the active workbench project may be unrelated.
export function useRunRecipient(runId:string,agentId?:string):ChatRecipient{
  return useRecipient(runId,{defaultAgent:agentId,project:true,execution:true});
}

function useRecipient(scope:string,{saved,defaultAgent,project,agents,execution}:{
  saved?:string;defaultAgent?:string;project:boolean;agents?:Snapshot['agents'];execution?:boolean;
}):ChatRecipient{
  const [choice,setChoice]=useState<{scope:string;id:string}>();
  const {reusableProfiles}=useConfiguredAgents([]);
  const gateway=!!desktopHost()?.agentGateway;
  const connections=useAgentConnections(gateway&&reusableProfiles.length>0);
  const connection=choice?.scope===scope?choice.id||undefined:saved;
  const profiles=execution&&gateway?dispatchableProfiles(reusableProfiles,connections??[]):reusableProfiles;
  const options=profiles.flatMap(profile=>{
    const {connectionId:id,tool}=profile;
    if(!id||!execution&&!['codex','claude','dsh','antigravity','hermes','workbuddy'].includes(tool)||
      tool==='workbuddy'&&profile.capabilities?.dispatch!==true)return [];
    const identity=configuredAgentIdentity(tool,profile);
    const logo=agents?.find(a=>a.id===identity.id)?.logo;
    const agent=logo?{...identity,logo}:identity;
    const live=connections?.find(row=>row.connectionId===id&&row.tool===tool&&(row.agentId||row.tool)===agent.id);
    if(gateway&&!live)return [];
    const health=live?.health;
    if(health?.connectionId===id&&Date.parse(health.expiresAt)>Date.now()&&
      (health.status==='unavailable'||health.canStart===false))return [];
    return [{id,agent,tool}];
  });
  const preferred=options.find(a=>a.agent.id===defaultAgent)??(execution?undefined:options[0]);
  const current=connection?options.find(a=>a.id===connection):preferred;
  // A live execution can only be transferred to a specific recipient.
  const automatic=execution?undefined:preferred;
  return {options,connection,current,automatic,reset:saved&&!connection?true:undefined,select:id=>setChoice({scope,id}),
    hint:project?'下一条消息带上当前对话和项目记忆':'下一条消息接着这段对话'};
}

export function useStudioRecipient(noteId:string,studio:Studio,defaultAgent?:string){
  return useChatRecipient(JSON.stringify([noteId,tripOwner(studio)]),studioChatChoice(studio),defaultAgent,!!studio.work?.owner);
}

// Execution uses the task's registered agent id and its own project binding.
export function taskRecipient(snapshot:Snapshot,available:ReadonlyMap<string,string>,agentId:string|undefined,selected:string,select:(id:string)=>void):ChatRecipient|undefined{
  const options=Array.from(available,([id,name])=>({id,agent:snapshot.agents.find(a=>a.id===id)??{id,name,color:'var(--qr-muted)'}}));
  if(!options.some(a=>a.id!==agentId))return;
  return {options,current:options.find(a=>a.id===(selected||agentId)),
    select:id=>select(id===agentId?'':id),hint:'确认转交后，带上项目记忆和任务进展'};
}

const Context=createContext<ChatRecipient|undefined>(undefined);
export const ChatAgentScope=Context.Provider;
export const useChatSelection=()=>useContext(Context);
export const useChatConnection=()=>useChatSelection()?.connection;

// The button around an old reply never replaces its actual author's logo.
// The composer alone previews the recipient of the next message.
export function ChatAgent({children,recipient,author,label,raw=false}:{
  children?:ReactNode;recipient?:ChatRecipient;author?:string;label?:string;raw?:boolean;
}){
  const chat=useContext(Context);
  const pick=recipient??chat;
  const [open,show]=useState(false);
  const trigger=useRef<HTMLButtonElement>(null);
  const panel=useRef<HTMLDivElement>(null);
  const id=useId();
  const active=pick?.current;
  const unavailable=!!pick?.connection&&!active;
  const close=(focus=true)=>{
    show(false);
    if(focus)trigger.current?.focus({preventScroll:true});
  };
  useLayoutEffect(()=>{
    const menu=panel.current,button=trigger.current;
    if(!open||!menu||!button)return;
    const position=()=>{
      const r=button.getBoundingClientRect();
      const height=menu.offsetHeight;
      const below=innerHeight-r.bottom;
      const down=below>=height+12||below>r.top;
      const top=down?r.bottom+6:r.top-height-6;
      menu.dataset.side=down?'below':'above';
      menu.style.left=Math.max(8,Math.min(r.left-5,innerWidth-menu.offsetWidth-8))+'px';
      menu.style.top=Math.max(8,Math.min(top,innerHeight-height-8))+'px';
    };
    menu.showPopover();
    position();
    const first=menu.querySelector<HTMLButtonElement>('button[aria-checked=true]')??menu.querySelector('button');
    (first??menu).focus({preventScroll:true});
    const toggle=()=>{if(!menu.matches(':popover-open'))show(false)};
    menu.addEventListener('toggle',toggle);
    window.addEventListener('resize',position);
    window.addEventListener('scroll',position,true);
    return ()=>{
      window.removeEventListener('resize',position);
      window.removeEventListener('scroll',position,true);
      menu.removeEventListener('toggle',toggle);
      if(menu.matches(':popover-open'))menu.hidePopover();
    };
  },[open,pick?.options.length]);
  if(!pick||!pick.options.length&&!unavailable)return <>{children}</>;
  const auto=!!pick.automatic&&!pick.connection;
  const name=(auto?'auto · ':'')+(active?.agent.name??'连接不可用');
  const hint=raw?'直接对话只发送本轮原话':pick.hint;
  if(!children){
    // Keep connection IDs out of the picker. Resolve the live option on change.
    return <AgentSelect task className="qd-chat-agent" label={label??'切换 Agent，当前'+name} hint={hint}
      agents={pick.options.map(row=>row.agent)} automatic={pick.automatic?.agent}
      value={auto?AUTO_AGENT:active?.agent.id??''} placeholder="重新选择 Agent" disabled={!pick.options.length}
      onChange={value=>{
        if(value===AUTO_AGENT){pick.select('');return}
        const chosen=pick.options.find(row=>row.agent.id===value);
        if(chosen)pick.select(chosen.id);
      }}/>;
  }
  const options=pick.automatic?[{...pick.automatic,id:AUTO_AGENT},...pick.options]:pick.options;
  const selected=auto?AUTO_AGENT:active?.id;
  return <>
    <button type="button" className="qd-chat-agent is-author" ref={trigger}
      title={'切换 Agent · '+hint} aria-label={(children&&author?author+' · ':'')+'切换 Agent，当前'+name}
      aria-haspopup="menu" aria-controls={open?id:undefined} aria-expanded={open} data-unavailable={unavailable||undefined}
      onClick={e=>{e.stopPropagation();show(!open)}}
      onKeyDown={e=>{if(['ArrowDown','ArrowUp'].includes(e.key)){e.preventDefault();show(true)}}}>
      {children}
    </button>
    {open&&<div popover="auto" id={id} ref={panel} className="qd-chat-choices" role="menu" aria-label="切换 Agent" tabIndex={-1}
      onClick={e=>e.stopPropagation()} onKeyDown={e=>{
        if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close();return}
        if(e.key==='Tab'){close();return}
        const rows=Array.from(e.currentTarget.querySelectorAll('button'));
        if(!rows.length||!['ArrowDown','ArrowUp','Home','End'].includes(e.key))return;
        e.stopPropagation();e.preventDefault();
        const index=rows.indexOf(document.activeElement as HTMLButtonElement);
        rows[e.key==='Home'?0:e.key==='End'?rows.length-1:(index+(e.key==='ArrowUp'?-1:1)+rows.length)%rows.length].focus();
      }}>
      {unavailable&&<p>所选连接已断开，请重新选择</p>}
      {options.map(row=><button type="button" key={row.id} role="menuitemradio" aria-checked={row.id===selected}
        onClick={()=>{pick.select(row.id===AUTO_AGENT?'':row.id);close()}}>
        <AgentLogo agent={row.agent} tool={row.tool} size={18}/><span>{row.id===AUTO_AGENT?'auto':row.agent.name}</span>
      </button>)}
    </div>}
  </>;
}
