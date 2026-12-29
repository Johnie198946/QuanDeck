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
import {Icon} from '../ui/Icon';
import './chat-agent.css';

type Candidate={id:string;agent:AgentLogoIdentity;tool?:ToolId};
export type ChatRecipient={
  options:Candidate[]; connection?:string; current?:Candidate; select:(value:string)=>void;
  hint:string;
};

export function useChatRecipient(scope:string,saved?:string,defaultAgent?:string,project=false,execution=false):ChatRecipient{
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
    const agent=configuredAgentIdentity(tool,profile);
    const live=connections?.find(row=>row.connectionId===id&&row.tool===tool&&(row.agentId||row.tool)===agent.id);
    if(gateway&&!live)return [];
    const health=live?.health;
    if(health?.connectionId===id&&Date.parse(health.expiresAt)>Date.now()&&
      (health.status==='unavailable'||health.canStart===false))return [];
    return [{id,agent,tool}];
  });
  const current=connection?options.find(a=>a.id===connection):
    options.find(a=>a.agent.id===defaultAgent)??options[0];
  return {options,connection,current,select:id=>setChoice({scope,id}),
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
export function ChatAgent({children,recipient,author,raw=false}:{
  children?:ReactNode;recipient?:ChatRecipient;author?:string;raw?:boolean;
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
      const top=below>=height+12||below>r.top?r.bottom+6:r.top-height-6;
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
  const name=active?.agent.name??'连接不可用';
  const hint=raw?'直接对话只发送本轮原话':pick.hint;
  return <>
    <button type="button" className={'qd-chat-agent'+(children?' is-author':'')} ref={trigger}
      title={'切换 Agent · '+hint} aria-label={(children&&author?author+' · ':'')+'切换 Agent，当前'+name}
      aria-haspopup="menu" aria-controls={open?id:undefined} aria-expanded={open} data-unavailable={unavailable||undefined}
      onClick={e=>{e.stopPropagation();show(!open)}}
      onKeyDown={e=>{if(['ArrowDown','ArrowUp'].includes(e.key)){e.preventDefault();show(true)}}}>
      {children??<>{active?<AgentLogo agent={active.agent} tool={active.tool} size={20}/>:<Icon name="user" size={17}/>}
        <Icon name="chevron-down" size={11}/></>}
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
      <p>{unavailable?'所选连接已断开，请重新选择':hint}</p>
      {pick.options.map(row=><button type="button" key={row.id} role="menuitemradio" aria-checked={row.id===active?.id}
        onClick={()=>{pick.select(row.id);close()}}>
        <AgentLogo agent={row.agent} tool={row.tool} size={21}/><span>{row.agent.name}</span>
        {row.id===active?.id&&<Icon name="check" size={15}/>}
      </button>)}
      {pick.options.length===1&&!unavailable&&<p>当前只有一位 Agent 可用</p>}
    </div>}
  </>;
}
