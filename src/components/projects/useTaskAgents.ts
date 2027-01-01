import {useEffect,useSyncExternalStore} from 'react';
import type {RuntimeCommands} from '../../data/runtimeContracts';
import type {Snapshot} from '../../data/types';
import {canAttemptAgentDispatch,dispatchableProfiles} from '../../integration/agentProfiles';
import {testForConfig,useConfiguredAgents} from '../../integration/configuredAgents';
import type {ManagedConnection} from '../../integration/contracts';
import {desktopHost} from '../../integration/desktop';
import {useWorkdeck} from '../../state/WorkdeckContext';

// Share one read across all pickers, including those mounted behind a dialog.
// A late response to an older configuration must not repopulate the menu.
let live:ManagedConnection[]|undefined;
let generation=0;
const listeners=new Set<()=>void>();
const current=()=>live;
let scheduled=false;
function refresh(){
  if(scheduled)return;
  scheduled=true;
  queueMicrotask(()=>{scheduled=false;if(listeners.size)readConnections();});
}
function readConnections(){
  const host=desktopHost();
  if(!host?.agentGateway)return;
  const request=++generation;
  const publish=(next:ManagedConnection[])=>{
    if(request!==generation)return;
    live=next;
    for(const notify of listeners)notify();
  };
  void host.agentGateway('/v1/connections').then(value=>{
    const list=(value as {connections?:ManagedConnection[]})?.connections;
    publish(Array.isArray(list)?list:[]);
  },()=>publish([]));
}
const events=['quandeck:agent-configured','quandeck:gateway-tested','quandeck:gateway-settings','focus','storage'];
function subscribe(notify:()=>void){
  listeners.add(notify);
  if(listeners.size===1)for(const event of events)window.addEventListener(event,refresh);
  return ()=>{
    listeners.delete(notify);
    if(!listeners.size){
      for(const event of events)window.removeEventListener(event,refresh);
      generation++;
      live=undefined;
    }
  };
}

const noSubscription=()=>()=>{};
const noConnections=()=>undefined;
export function useAgentConnections(enabled:boolean,projectId?:string){
  const connections=useSyncExternalStore(enabled?subscribe:noSubscription,enabled?current:noConnections);
  useEffect(()=>{if(enabled)refresh();},[enabled,projectId]);
  return connections;
}

export function useTaskAgents(target?:Snapshot){
  const {api,snap}=useWorkdeck();
  const {configured,reusableProfiles,tested}=useConfiguredAgents(target?.agents??[]);
  const runtime=api as typeof api & Partial<RuntimeCommands>;
  const canRun=api.mode==='live' && typeof runtime.dispatchProjectTask==='function';
  const host=desktopHost();
  const needsConnections=!!(canRun&&host?.agentGateway&&reusableProfiles.length);
  const connections=useAgentConnections(needsConnections,target?.project.id);
  const available=Object.assign(new Map<string,string>(),{identities:target?.agents??snap.agents});
  if(canRun){
    const profiles=host?.agentGateway ? dispatchableProfiles(reusableProfiles,connections??[]) : reusableProfiles;
    for(const profile of profiles){
      const id=profile.agentId||profile.tool;
      const binding=target?.runtimeConnections?.[id];
      const saved=configured.find(record=>record===profile);
      if(!saved || !host && profile.scope!=='application' && binding?.connectionId!==profile.connectionId)continue;
      const receipt=testForConfig(saved,tested);
      // A matching native capability can supply a legacy profile's missing
      // receipt, but it never overrides an explicit failed login check.
      if((!host?.agentGateway || receipt) && !canAttemptAgentDispatch(profile,binding,receipt))continue;
      available.set(id,profile.displayName||target?.agents.find(a=>a.id===id)?.name||id);
    }
    // A standalone project bridge without an application registry owns its
    // bindings. Never use these as a fallback for a missing desktop profile.
    if(!host?.agentGateway && !configured.length)for(const agent of target?.agents??[]){
      const binding=target?.runtimeConnections?.[agent.id];
      if(binding?.connectionId && canAttemptAgentDispatch(undefined,binding))available.set(agent.id,agent.name);
    }
  }
  const preferred=(target??snap).defaultAgent;
  const defaultId=available.has(preferred)?preferred:available.keys().next().value??'';
  return {available,defaultId,host,runtime,canRun,configured,loading:needsConnections&&!connections};
}
