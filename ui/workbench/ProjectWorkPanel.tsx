import {useMemo,useState,type ReactNode} from 'react';
import {Icon} from '../../src/components/ui/Icon';
import type {KnowledgeNote} from '../../src/data/knowledgeNotes';
import {boardLanes,type BoardCard} from '../../src/data/projections/homeBoardData';
import {projectWork,discardedWork,matchesWork,todayBucket,type ViewMode,type WorkScope,type WorkFilter} from '../../src/data/projections/projectWork';
import type {ProjectStep} from '../../src/data/projections/projectDesk';
import {ProjectKanban} from './ProjectKanban';
import {ProjectDaily,useTodayList} from './ProjectDaily';
import {ProjectTaskTable} from './ProjectTaskTable';
import {ProjectTimeline} from './ProjectTimeline';
import {useWorkActions} from './ProjectWorkActions';
import {WorkTitle} from './ProjectWorkControls';
import type {OpenCollectionNote} from './ProjectSpaceCollection';
import './project-work.css';
import './project-kanban.css';
import './project-daily.css';

type Props={scopes:WorkScope[];cards:BoardCard[];mode:ViewMode;cross?:boolean;
  notes:KnowledgeNote[];note:OpenCollectionNote;create:(projectId?:string)=>void;
  step:(step:ProjectStep)=>void;project:(id:string)=>void;schedule?:ReactNode};

type Option={id:string;label:string};
function Selector({name,value,change,options}:{name:string;value:string;change:(id:string)=>void;options:Option[]}){
  return <select aria-label={name} value={value} data-selected={value||undefined} onChange={e=>change(e.target.value)}>
    {options.map(option=><option key={option.id} value={option.id}>{option.label}</option>)}
  </select>;
}

export function ProjectWorkPanel({scopes,cards,notes,mode,note,cross,step,project,create,schedule}:Props){
  const [filter,set]=useState<WorkFilter>({});
  const [appointments,show]=useState(false);
  const daily=useTodayList();
  const items=useMemo(()=>projectWork(scopes),[scopes]);
  const single=scopes[0];
  const history=useMemo(()=>cross||!single?[]:discardedWork(single,cards),[cards,single,cross]);
  const actions=useWorkActions(items,item=>step(item.step));
  const projectId=cross?scopes.find(s=>s.snapshot.project.id===filter.project)?.snapshot.project.id:single?.snapshot.project.id;
  const add=()=>create(projectId);
  const query={...filter,project:projectId,state:filter.state};
  const now=mode==='today';
  const selected=items.filter(item=>matchesWork(item,query)&&(!now||todayBucket(item,daily.choices)));
  const discarded=history.filter(item=>matchesWork(item,query));
  const agentNames=new Map<string,string>();
  for(const item of items){
    for(const id of item.card.agentIds??[])agentNames.set(id,item.snapshot.agents.find(a=>a.id===id)?.name??id);
  }
  const owners=[{id:'',label:'全部执行人'},{id:'me',label:'我负责的'},{id:'agent',label:'Agent 负责的'},
    ...Array.from(agentNames,([id,label])=>({id:'agent:'+id,label})),{id:'unassigned',label:'待分派'}];
  const statuses=[{id:'',label:'全部状态'},{id:'open',label:'未完成'},{id:'mine',label:'等我处理'},{id:'late',label:'已逾期'},
    ...boardLanes(items.map(i=>i.card)).map(([id,label])=>({id,label:id==='blocked'?'受阻':label}))];
  const narrowed=!!(query.term?.trim()||query.owner||query.state||cross&&projectId);
  const calendar=mode==='timeline'&&appointments;
  const board=mode==='board';
  const setFilter=(name:keyof WorkFilter)=>(value:string)=>set(f=>({...f,[name]:value}));
  if(!single)return null;
  return <div ref={actions.root} className="qpw" data-mode={mode}>
    <div className="qpw-toolbar">
      <div>
        {mode==='timeline'&&<div className="qpw-timing" role="group" aria-label="时间线内容" data-segment-control>
          <button type="button" aria-pressed={!appointments} onClick={()=>show(false)}>项目排期</button>
          <button type="button" aria-pressed={appointments} onClick={()=>show(true)}>日程</button>
        </div>}
        {now&&<span className="qpw-day">{Number(single.desk.today.slice(5,7))} 月 {Number(single.desk.today.slice(8))} 日</span>}
        {cross&&<Selector name="按项目筛选" value={projectId??''} change={setFilter('project')}
          options={[{id:'',label:'全部项目'},...scopes.map(({snapshot:{project}})=>({id:project.id,label:project.name}))]}/>}
        {!now&&!calendar&&<Selector name="按执行人筛选" value={filter.owner??''} options={owners} change={setFilter('owner')}/>}
        {!board&&!calendar&&!now&&<Selector name="按任务状态筛选" value={filter.state??''} options={statuses} change={setFilter('state')}/>}
        {board&&<button type="button" className="qpw-mine" aria-pressed={filter.state==='mine'}
          onClick={()=>setFilter('state')(filter.state==='mine'?'':'mine')}>等我处理</button>}
      </div>
      <div>
        {!calendar&&<label className="qpw-search"><Icon name="search" size={16}/>
          <input type="search" aria-label="搜索任务" placeholder="搜索任务" value={filter.term??''} onChange={e=>setFilter('term')(e.target.value)}/>
        </label>}
        <button type="button" className="qr-primary-action" onClick={add} aria-haspopup="dialog"><Icon name="plus" size={16}/>新建任务</button>
      </div>
    </div>
    {calendar?schedule:!selected.length&&(!now||narrowed)?<div className="qpw-empty" role="status">
      <p>{narrowed?'没有符合条件的任务':mode==='timeline'?'创建任务后，就能在这里安排日期。':'还没有任务'}</p>
      {narrowed?<button type="button" className="qdesk-link" onClick={()=>set({})}>清除筛选</button>:
        <button type="button" className="qdesk-link" onClick={add}><Icon name="plus" size={15}/>添加第一项任务</button>}
    </div>:now?<ProjectDaily items={selected} actions={actions} daily={daily} project={project} create={add} notes={notes} note={note}/>:
      board?<ProjectKanban items={selected} actions={actions} cross={cross} create={add} project={project}/>:
      mode==='tasks'?<ProjectTaskTable items={selected} snapshot={single.snapshot} actions={actions}/>:
      <ProjectTimeline actions={actions} items={selected} scope={single}/>}
    {!calendar&&!!discarded.length&&mode!=='timeline'&&<details className="qpw-archive">
      <summary>废止记录 · {discarded.length}</summary>
      <section aria-label="废止记录">{discarded.map(item=>
        <WorkTitle key={item.key} item={item} actions={actions} details="已废止"/>)}</section>
    </details>}
    {actions.dialog}
  </div>;
}
