import {useChatSelection} from '../chat/ChatAgent';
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
  const list=profiles();
  const profile=connection ? list.find(p=>p.connectionId===connection) : historical ? undefined : list[0];
  const agent=profile && configuredAgentIdentity(profile.tool,profile);
  const name=agent?.name || (connection || historical ? 'Agent' : '默认 Agent');
  return <span className="qn-agent-identity" title={name}>
    {agent ? <AgentLogo agent={agent} tool={profile?.tool} size={size}/> :
      <i aria-hidden="true" style={{width:size,height:size}}><Icon name={fallback} size={Math.round(size*.7)}/></i>}
    {!compact && <span>{name}</span>}
  </span>;
}

export function useQuestionContext(projects:Project[], defaultProject?:string, defaultAgent?:string) {
  const [choice,choose]=useState<string>();
  const [agent,selectAgent]=useState<string>();
  const projectId=choice ?? defaultProject ?? '';
  const shared=useChatSelection();
  const connection=shared?.connection??agent??defaultAgent;
  const unavailableProject=!!projectId && !projects.some(p=>p.id===projectId);
  const materials:QuestionMaterials={
    ...(projectId && {discussionProjectId:projectId}),
    ...(choice!==undefined && {noteProjectChoice:choice}),
    ...(connection && {agentConnectionId:connection}),
  };
  return {projectId, unavailableProject, materials, picker:<QuestionContext
    projects={projects} projectId={projectId} choose={choose} connection={connection} selectAgent={shared?.select??selectAgent}/>};
}

function QuestionContext({projects,projectId,choose,connection,selectAgent}:{
  projects:Project[]; projectId:string; choose:(id:string)=>void; connection?:string; selectAgent:(id:string)=>void;
}) {
  const id=useId();
  const root=useRef<HTMLDivElement>(null);
  const [panel,setPanel]=useState<'agent'|'project'>();
  const [query,setQuery]=useState('');
  const agents=profiles();
  const project=projects.find(p=>p.id===projectId);
  const filtered=projects.filter(p=>p.name.toLowerCase().includes(query.trim().toLowerCase()));
  const close=()=>{
    setPanel(undefined);
    setQuery('');
    root.current?.closest('form')?.querySelector('textarea')?.focus({preventScroll:true});
  };
  return <div className="qn-context" ref={root} onKeyDown={event=>{
    if(event.key==='Escape' && panel){event.preventDefault();event.stopPropagation();close();}
  }}>
    <div className="qn-context-row">
      <button type="button" aria-label="选择回答者" aria-expanded={panel==='agent'} aria-controls={id}
        onClick={()=>setPanel(panel==='agent'?undefined:'agent')}>
        <QuestionAgent connection={connection}/><Icon name="chevron-down" size={12}/>
      </button>
      <button type="button" aria-label="选择项目背景" aria-expanded={panel==='project'} aria-controls={id}
        onClick={()=>setPanel(panel==='project'?undefined:'project')}>
        <Icon name="folder" size={14}/><span>{project?.name || (projectId?'项目已不可用':'不附带项目')}</span><Icon name="chevron-down" size={12}/>
      </button>
    </div>
    {panel && <section className="qn-options" id={id} aria-label={panel==='agent'?'回答者':'项目背景'}>
      {panel==='agent' ? <>
        {!agents.length && <span>当前使用默认 Agent</span>}
        {agents.map(a=><button key={a.connectionId} type="button" aria-pressed={a.connectionId===(connection || agents[0]?.connectionId)}
          onClick={()=>{selectAgent(a.connectionId!);close();}}><QuestionAgent connection={a.connectionId} size={23}/><Icon name="check" size={15}/></button>)}
      </> : <>
        {projects.length>5 && <input type="search" aria-label="搜索项目" placeholder="搜索项目" value={query} onChange={e=>setQuery(e.target.value)}
          onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();if(!e.nativeEvent.isComposing && filtered.length===1){choose(filtered[0].id);close();}}}}/>}
        {[{id:'',name:'不附带项目'},...filtered].map(p=><button key={p.id} type="button" aria-pressed={p.id===projectId}
          onClick={()=>{choose(p.id);close();}}><Icon name={p.id?'folder':'close'} size={16}/><span>{p.name}</span><Icon name="check" size={15}/></button>)}
      </>}
    </section>}
  </div>;
}
