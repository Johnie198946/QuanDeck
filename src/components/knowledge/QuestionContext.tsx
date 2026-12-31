import {ChatAgent,useChatRecipient,useChatSelection,type ChatRecipient} from '../chat/ChatAgent';
import {useWorkdeck} from '../../state/WorkdeckContext';
import {useId, useRef, useState} from 'react';
import {configuredAgentIdentity, getConfiguredAgents} from '../../integration/configuredAgents';
import type {QuestionMaterials} from '../../data/knowledgeNotes';
import {AgentLogo} from '../ui/AgentLogo';
import {Icon,type IconName} from '../ui/Icon';
import './question-context.css';

type Project = {id:string; name:string};
const profiles = () => getConfiguredAgents().filter(a=>a.connectionId &&
  (['codex','claude','dsh','antigravity','hermes'].includes(a.tool) || a.tool==='workbuddy' && a.capabilities?.dispatch===true));

export function QuestionAgent({connection, size=18, compact=false, historical=false, fallback="ask-ai"}: {
  connection?:string; size?:number; compact?:boolean; historical?:boolean; fallback?:IconName;
}) {
  const {snap}=useWorkdeck();
  const list=profiles();
  const profile=connection ? list.find(p=>p.connectionId===connection) : historical ? undefined :
    list.find(p=>(p.agentId||p.tool)===snap.defaultAgent)??list[0];
  const identity=profile && configuredAgentIdentity(profile.tool,profile);
  const agent=identity&&{...identity,logo:snap.agents.find(a=>a.id===identity.id)?.logo};
  const name=agent?.name || (connection || historical ? 'Agent' : '默认 Agent');
  return <span className="qn-agent-identity" title={name}>
    {agent ? <AgentLogo agent={agent} tool={profile?.tool} size={size}/> :
      <i aria-hidden="true" style={{width:size,height:size}}><Icon name={fallback} size={Math.round(size*.7)}/></i>}
    {!compact && <span>{name}</span>}
  </span>;
}

export function useQuestionContext(projects:Project[], defaultProject?:string, defaultAgent?:string) {
  const [choice,choose]=useState<string>();
  const projectId=choice ?? defaultProject ?? '';
  const local=useChatRecipient(defaultAgent??'selection',defaultAgent,undefined,!!projectId);
  const recipient=useChatSelection()??local;
  // Follow-ups otherwise inherit their original author. An explicit return to
  // auto must resolve the current connection before that inheritance happens.
  const connection=recipient.connection??(recipient.reset?recipient.automatic?.id:undefined);
  const unavailableProject=!!projectId && !projects.some(p=>p.id===projectId);
  const materials:QuestionMaterials={
    ...(projectId && {discussionProjectId:projectId}),
    ...(choice!==undefined && {noteProjectChoice:choice}),
    ...(connection && {agentConnectionId:connection}),
  };
  return {projectId, unavailableProject, materials, picker:<QuestionContext
    projects={projects} projectId={projectId} choose={choose} recipient={recipient}/>};
}

function QuestionContext({projects,projectId,choose,recipient}:{
  projects:Project[]; projectId:string; choose:(id:string)=>void; recipient:ChatRecipient;
}) {
  const id=useId();
  const root=useRef<HTMLDivElement>(null);
  const [panel,setPanel]=useState(false);
  const [query,setQuery]=useState('');
  const project=projects.find(p=>p.id===projectId);
  const filtered=projects.filter(p=>p.name.toLowerCase().includes(query.trim().toLowerCase()));
  const close=()=>{
    setPanel(false);
    setQuery('');
    root.current?.closest('form')?.querySelector('textarea')?.focus({preventScroll:true});
  };
  return <div className="qn-context" ref={root} onKeyDown={event=>{
    if(event.key==='Escape' && panel){event.preventDefault();event.stopPropagation();close();}
  }}>
    <div className="qn-context-row">
      <ChatAgent label="选择回答者" recipient={{...recipient,select:id=>{recipient.select(id);close()}}}/>
      <button type="button" aria-label="选择项目背景" aria-expanded={panel} aria-controls={id}
        onClick={()=>setPanel(!panel)}>
        <Icon name="folder" size={14}/><span>{project?.name || (projectId?'项目已不可用':'不附带项目')}</span><Icon name="chevron-down" size={12}/>
      </button>
    </div>
    {panel && <section className="qn-options" id={id} aria-label="项目背景">
        {projects.length>5 && <input type="search" aria-label="搜索项目" placeholder="搜索项目" value={query} onChange={e=>setQuery(e.target.value)}
          onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();if(!e.nativeEvent.isComposing && filtered.length===1){choose(filtered[0].id);close();}}}}/>}
        {[{id:'',name:'不附带项目'},...filtered].map(p=><button key={p.id} type="button" aria-pressed={p.id===projectId}
          onClick={()=>{choose(p.id);close();}}><Icon name={p.id?'folder':'close'} size={16}/><span>{p.name}</span><Icon name="check" size={15}/></button>)}
    </section>}
  </div>;
}
