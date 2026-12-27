import {useId,useMemo,useRef,useState,type ReactNode} from 'react';
import {projectFacts} from '../../src/data/projections/projectPortfolio';
import {ProjectHealth,ProjectRiskDialog} from './ProjectHealth';
import {logKinds,type ProjectLogEntry} from '../../src/data/projectLog';
import type {Snapshot} from '../../src/data/types';
import {moveTo,workItem} from '../../src/data/projections/projectWork';
import {TaskDispositionButton} from '../../src/components/projects/TaskDispositionButton';
import type {ProjectDeliverables,ProjectResult} from '../../src/data/projections/projectDeliverables';
import {DeliveryStats,ProjectDeliveryPanel,resultCaption} from './ProjectDeliveryPanel';
import {Icon} from '../../src/components/ui/Icon';
import type {projectIntroduction} from './projectDirectorySummary';
import {deskDue,type ProjectDesk,type ProjectStep} from '../../src/data/projections/projectDesk';
import type {projectWriting} from '../../src/data/projections/projectWriting';
import {AddProjectTask,ProjectFolder,ProjectProgressMark,ProjectWhen} from './ProjectSignals';
import './project-overview.css';

type Props = {
  snapshot:Snapshot; desk:ProjectDesk; cover?:string; documents:ReturnType<typeof projectWriting>;
  results:ProjectDeliverables;showResult:(row:ProjectResult)=>void; introduction:ReturnType<typeof projectIntroduction>;
  tools:ReactNode; attention:ReactNode; trip:boolean; materialCount:number;
  openTask:(taskId:string,itemId?:string)=>void;
  edit:()=>void; create:()=>void; open:(step:ProjectStep)=>void; tasks:()=>void;
  timeline:()=>void; board:()=>void;
  read:(id:string)=>void; materials:()=>void; guide:()=>void; resources:()=>void;
};

function SummaryFolder({project,cover,complete,documents,materials,resources,guide,read,trip,results,showResult}:Pick<Props,'results'|'showResult'|'cover'|'documents'|'materials'|'resources'|'guide'|'read'|'trip'>&{project:Snapshot['project'];complete:boolean}){
  const featured=[...new Set([results.latest,results.pending[0],results.versions[0]])]
    .filter((row):row is ProjectResult=>!!row&&row.kind!=='draft');
  const id=useId(),popover=useRef<HTMLDivElement>(null);
  const [expanded,show]=useState(false);
  const sections={versions:results.versions,pending:results.pending,working:[]};
  const [tab,select]=useState<keyof typeof sections>();
  const current=tab&&sections[tab].length?tab:undefined;
  const highlights=current?sections[current]:featured;
  const listId=useId();
  const go=(fn:()=>void)=>{popover.current?.hidePopover();fn();};
  return <>
    <button type="button" className="qpf-trigger" popoverTarget={id} aria-expanded={expanded} aria-controls={id}
      aria-label="打开项目文件夹" title="项目文件夹">
      <ProjectFolder id={project.id} color={project.color} cover={cover} complete={complete}/>
    </button>
    <div popover="auto" ref={popover} id={id} className="qpf-reasons qpf-library" onBeforeToggle={e=>{
      const opening=e.newState==='open';
      show(opening);
      if(opening)select(undefined);
    }}>
      <strong>项目文件夹</strong>
      {!!results.versions.length&&<DeliveryStats sections={sections} id={listId} current={current} show={select}/>}
      <div id={listId} className="qpf-editions">
        {highlights.map(row=><button type="button" key={row.id} title={row.title} onClick={()=>go(()=>showResult(row))}>
          <Icon name={row.reviewable?'check-circle':'document'} size={16}/>
          <span>{resultCaption(row)} · {row.title}
            {current&&row.taskTitle&&row.taskTitle!==row.title&&<small>{row.taskTitle}</small>}
          </span>
        </button>)}
      </div>
      {documents.filter(doc=>!featured.some(row=>row.kind==='guide'&&row.title===doc.title)).slice(0,featured.length?1:3).map(doc=><button type="button" key={doc.id} onClick={()=>go(()=>read(doc.id))}>
        <Icon name="document" size={16}/><span>{doc.title}</span>
      </button>)}
      <button type="button" onClick={()=>go(guide)}><Icon name={trip?'map':'list-bullets'} size={16}/>{trip?'行程攻略':'成果笔记'}</button>
      <button type="button" onClick={()=>go(materials)}><Icon name="bookmark" size={16}/>资料收藏</button>
      <button type="button" onClick={()=>go(resources)}>全部资料与成果<Icon name="arrow-right" size={14}/></button>
    </div>
  </>;
}

function RecentApprovals({accepted,open}:{accepted:ProjectDeliverables['accepted'];open:Props['openTask']}){
  const list=useId();
  const [expanded,show]=useState(false);
  if(!accepted.length)return null;
  return <div className="qdesk-approved" role="group" aria-label="最近验收">
    <ul id={list}>{(expanded?accepted:accepted.slice(0,1)).map(row=><li key={row.id}>
      <button type="button" className="qdesk-read" onClick={()=>open(row.taskId,row.itemId)}
        aria-label={'打开原任务：'+row.title+'，v'+row.version+' 已验收'}>
        <Icon name="check-circle" size={18}/>
        <span><small>v{row.version} 已验收</small><strong title={row.title}>{row.title}</strong></span>
        <span>查看原任务</span><Icon name="arrow-right" size={15}/>
      </button>
    </li>)}</ul>
    {accepted.length>1&&<button type="button" className="qdesk-link" aria-expanded={expanded} aria-controls={list}
      onClick={()=>show(!expanded)}>{expanded?'收起':'另有 '+(accepted.length-1)+' 项已验收任务'}<Icon name="chevron-down" size={14}/></button>}
  </div>;
}

function Step({step,desk,open,first,snapshot,revision}:{revision?:{version:number;updated:boolean};snapshot:Snapshot;step:ProjectStep;desk:ProjectDesk;open:Props['open'];first:boolean}){
  const {card,status}=step;
  const {today}=desk;
  const item=workItem({snapshot,desk},step);
  const {task}=item;
  const personal=moveTo(item,'done').type==='complete';
  return <li className="qdesk-next" data-current={first||undefined}>
    {personal&&task?<TaskDispositionButton key={task.id} compact action="complete" snapshot={snapshot} taskId={task.id}/>:
      <span className="qdesk-state" data-phase={card.state} aria-hidden="true"/>}
    <button className="qdesk-read" type="button" onClick={()=>open(step)} aria-label={'打开任务：'+card.title}>
      <span><strong>{card.title}</strong>
        <span className="qdesk-meta"><span data-returned={!!revision||undefined}>{revision?(revision.updated?'要求已更新 · 待改稿':'v'+revision.version+' 已退回 · 待修改'):status}</span>{card.ownerName&&card.ownerName!=='我'&&<span>{card.ownerName}</span>}
          <ProjectWhen step={step} today={today}/>
        </span>
      </span>
      <Icon name="arrow-right" size={17}/>
    </button>
  </li>;
}

export function ProjectSpaceSummary({snapshot,desk,introduction,cover,documents,results,showResult,attention,tools,edit,create,open,openTask,tasks,read,trip,materialCount,materials,guide,resources,timeline,board}:Props){
  const {today,project,total,done,steps,responses}=desk;
  const {goal,waiting}=introduction;
  const facts=useMemo(()=>projectFacts(snapshot,desk,!!results.latest),[snapshot,desk,results.latest]);
  const [log,record]=useState<{entry?:ProjectLogEntry}>();
  const deadline=facts.target;
  const upcoming=facts.milestones.slice().sort((a,b)=>(a.due??'9999').localeCompare(b.due??'9999')).slice(0,3);
  const lead=project.ownerName?.trim();
  const revision=(step:ProjectStep)=>step.card.taskId?results.changes.get(step.card.taskId):undefined;
  const pending=steps.filter(s=>!s.reminder).sort((a,b)=>Number(!!revision(b))-Number(!!revision(a))).slice(0,4);
  const allDone=total>0&&total===done;
  return <div className="qdesk-overview" data-project-id={project.id}>
    <header className="qdesk-heading">
      <div>
        <SummaryFolder {...{project,cover,documents,materials,resources,guide,read,trip,results,showResult}} complete={allDone}/>
        <h1>{project.name}</h1>
        <button type="button" className="qdesk-icon" aria-label="编辑项目" title="编辑项目" onClick={edit}><Icon name="pencil" size={16}/></button>
      </div>
      {!!total&&<AddProjectTask onClick={create}/>}
    </header>
    {goal&&<p className="qdesk-goal" role={waiting?'status':undefined}>{goal}</p>}
    <div className="qpf-facts">
      <ProjectHealth snapshot={snapshot} facts={facts} step={open} edit={edit}/>
      <button className="qpf-lead" type="button" onClick={edit} aria-label={'项目负责人：'+(lead||'未设置')} title="修改项目负责人">
        {lead&&lead!=='我'?<i>{Array.from(lead)[0]}</i>:<Icon name="user" size={15}/>}<span>{lead||'设置负责人'}</span>
      </button>
      <button className="qpf-target" type="button" onClick={edit} aria-label={'项目截止日：'+(deadline||'未设置')} data-late={facts.overdue||undefined}>
        <Icon name="calendar" size={15}/>{deadline?<time dateTime={deadline}>{deskDue(deadline,today)}截止</time>:'设置截止日'}
      </button>
      {!!total&&<button type="button" className="qdesk-link" onClick={board} aria-label="在看板中跟进"><Icon name="kanban" size={16}/>查看看板</button>}
    </div>
    {(!trip||results.versions.length>0||results.drafts.length>0)&&<ProjectDeliveryPanel snapshot={snapshot} results={results} open={showResult} materials={materialCount} guide={guide} create={create} complete={allDone}/>}
    <RecentApprovals key={project.id} accepted={results.accepted} open={openTask}/>
    {!!responses.length&&attention}
    <div className="qdesk-layout">
      <section aria-label="项目任务">
        <div className="qdesk-subhead">
          <h2>{allDone?'任务已全部完成':pending.length||!total?'下一步':'任务进度'}</h2>
          <ProjectProgressMark done={done} total={total}/>
        </div>
        {!total?<div className="qdesk-begin">
          <p>这个项目还没有任务。</p>
          <button type="button" className="qr-primary-action" aria-haspopup="dialog" onClick={create}><Icon name="plus" size={16}/>添加第一项任务</button>
        </div>:<>
          {!!pending.length&&<ul>{pending.map((step,i)=><Step key={step.card.key} snapshot={snapshot} step={step} open={open} desk={desk} first={i===0} revision={revision(step)}/>)}</ul>}
          <button type="button" className="qdesk-link" onClick={tasks}>查看全部任务<Icon name="chevron-right" size={14}/></button>
        </>}
        {(!!total||!!facts.log.length||!!facts.resolved.length)&&<div className="qpf-watch">
          <div className="qdesk-subhead"><h2>风险与决策</h2>
            <button type="button" className="qdesk-link" onClick={()=>record({})}><Icon name="plus" size={15}/>登记风险</button>
          </div>
          {facts.log.length?<ul>{facts.log.map(entry=><li key={entry.id}>
            <button type="button" onClick={()=>record({entry})}><span><strong>{entry.subject}</strong>
              <small>{[logKinds[entry.kind],entry.owner,entry.due&&deskDue(entry.due,today)+' 截止'].filter(Boolean).join(' · ')}</small>
            </span><Icon name="chevron-right" size={15}/></button>
          </li>)}</ul>:!facts.resolved.length&&<p>暂无待跟进的记录</p>}
          {!!facts.resolved.length&&<details>
            <summary>已处理 · {facts.resolved.length}</summary>
            <ul>{facts.resolved.map(entry=><li key={entry.id}>
              <button type="button" onClick={()=>record({entry})}>
                <span><strong>{entry.subject}</strong><small>{entry.resolution}</small></span>
                <Icon name="chevron-right" size={15}/>
              </button>
            </li>)}</ul>
          </details>}
        </div>}
      </section>
      <aside aria-label="项目资料">
        {!!total&&<section className="qpf-keydates">
          <div className="qdesk-subhead"><h2>里程碑</h2>
            <button type="button" className="qdesk-link" onClick={timeline}>时间线<Icon name="chevron-right" size={13}/></button>
          </div>
          {upcoming.length?<ul>{upcoming.map(step=><li key={step.card.key}>
            <button type="button" onClick={()=>open(step)} aria-label={'查看里程碑 '+step.card.title}>
              <i/><span>{step.card.title}</span><ProjectWhen step={step} today={today}/>
            </button></li>)}</ul>:<button type="button" className="qdesk-link" onClick={timeline}>{allDone?'查看已完成的计划':'从任务中设置里程碑'}<Icon name="arrow-right" size={14}/></button>}
        </section>}
        <div className="qdesk-subhead"><h2>资料与成果</h2>
          <button type="button" className="qdesk-link" onClick={resources}>全部<Icon name="chevron-right" size={13}/></button>
        </div>
        <ul className="qdesk-references">
          {documents.slice(0,3).map(doc=><li key={doc.id}>
            <button type="button" onClick={()=>read(doc.id)} title={doc.title}><Icon name="document" size={16}/><span>{doc.title}</span></button>
          </li>)}
          <li><button type="button" onClick={guide}><Icon name={trip?'map':'list-bullets'} size={16}/>{trip?'行程攻略':'成果笔记'}</button></li>
          <li><button type="button" aria-label="资料收藏" onClick={materials}><Icon name="bookmark" size={16}/>资料收藏{!!materialCount&&<small>{materialCount}</small>}</button></li>
        </ul>
        <div className="qdesk-writing">{tools}</div>
      </aside>
    </div>
    {log&&<ProjectRiskDialog snapshot={snapshot} entry={log.entry} close={()=>record(undefined)}/>}
  </div>;
}
