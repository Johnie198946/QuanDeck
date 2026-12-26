import type {ReactNode} from 'react';
import type {Snapshot} from '../../src/data/types';
import {canSettleTask} from '../../src/data/taskDisposition';
import {TaskDispositionButton} from '../../src/components/projects/TaskDispositionButton';
import {readableNoteLines} from './libraryText';
import {Icon} from '../../src/components/ui/Icon';
import {projectGoal} from '../../src/data/projectGoal';
import {deskDue,type ProjectDesk,type ProjectStep} from '../../src/data/projections/projectDesk';
import {projectDay} from '../../src/data/projections/projectManagement';
import type {projectWriting} from '../../src/data/projections/projectWriting';
import {AddProjectTask,ProjectFolder,ProjectProgressMark,ProjectWhen} from './ProjectSignals';
import './project-overview.css';

type Props = {
  snapshot:Snapshot; desk:ProjectDesk; cover?:string; documents:ReturnType<typeof projectWriting>;
  report?:{title:string;text:string};
  tools:ReactNode; attention:ReactNode; trip:boolean; materialCount:number;
  edit:()=>void; create:()=>void; open:(step:ProjectStep)=>void; tasks:()=>void;
  read:(id:string)=>void; materials:()=>void; guide:()=>void; resources:()=>void;
};

function Step({step,today,open,first,snapshot}:{snapshot:Snapshot;step:ProjectStep;today:string;open:Props['open'];first:boolean}){
  const {card,status}=step;
  const task=card.taskId?snapshot.tasks[card.taskId]:undefined;
  const personal=task&&task.owner==='me'&&!task.sessionIds.length&&!task.plannedAgentId&&!task.noteWork&&
    !card.steps.length&&card.state!=='review'&&card.state!=='blocked'&&canSettleTask(snapshot,task.id,'complete');
  return <li className="qdesk-next" data-current={first||undefined}>
    {personal&&task?<TaskDispositionButton key={task.id} compact action="complete" snapshot={snapshot} taskId={task.id}/>:
      <span className="qdesk-state" data-phase={card.state} aria-hidden="true"/>}
    <button className="qdesk-read" type="button" onClick={()=>open(step)} aria-label={'打开任务：'+card.title}>
      <span><strong>{card.title}</strong>
        <span className="qdesk-meta"><span>{status}</span>{card.ownerName&&card.ownerName!=='我'&&<span>{card.ownerName}</span>}
          <ProjectWhen step={step} today={today}/>
        </span>
      </span>
      <Icon name="arrow-right" size={17}/>
    </button>
  </li>;
}

export function ProjectSpaceSummary({snapshot,desk,cover,documents,report,attention,tools,edit,create,open,tasks,read,trip,materialCount,materials,guide,resources}:Props){
  const {today,project,total,done,steps,responses}=desk;
  const goal=projectGoal(project).goal;
  const deadline=projectDay(project.deadline,project.timeZone||'Asia/Shanghai');
  const pending=steps.filter(s=>!s.reminder).slice(0,4);
  const allDone=total>0&&total===done;
  const excerpt=report&&readableNoteLines(report.text.slice(0,2400).replace(/^#{1,6}\s+.*$/gmu,'').replace(/\[S\d+\]/gu,'')).find(line=>line!==report.title);
  return <div className="qdesk-overview" data-project-id={project.id}>
    <header className="qdesk-heading">
      <div>
        <ProjectFolder id={project.id} color={project.color} cover={cover} complete={allDone}/>
        <h1>{project.name}</h1>
        <button type="button" className="qdesk-icon" aria-label="编辑项目" title="编辑项目" onClick={edit}><Icon name="pencil" size={16}/></button>
      </div>
      {!!total&&<AddProjectTask onClick={create}/>}
    </header>
    {(goal||deadline)&&<div className="qdesk-goal">
      {goal&&<p>{goal}</p>}
      {deadline&&<time dateTime={deadline}><Icon name="calendar" size={14}/>{deskDue(deadline,today)}截止</time>}
    </div>}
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
          {!!pending.length&&<ul>{pending.map((step,i)=><Step key={step.card.key} snapshot={snapshot} step={step} open={open} today={today} first={i===0}/>)}</ul>}
          <button type="button" className="qdesk-link" onClick={tasks}>查看全部任务<Icon name="chevron-right" size={14}/></button>
        </>}
      </section>
      <aside aria-label="项目资料">
        <div className="qdesk-subhead"><h2>资料与成果</h2>
          <button type="button" className="qdesk-link" onClick={resources}>全部<Icon name="chevron-right" size={13}/></button>
        </div>
        {!trip&&report&&<button type="button" className="qdesk-reading" onClick={guide} aria-label={'继续阅读：'+report.title}>
          <strong>{report.title}</strong>{excerpt&&<span>{excerpt}</span>}
        </button>}
        <ul className="qdesk-references">
          {documents.slice(0,3).map(doc=><li key={doc.id}>
            <button type="button" onClick={()=>read(doc.id)} title={doc.title}><Icon name="document" size={16}/><span>{doc.title}</span></button>
          </li>)}
          {(trip||!report)&&<li><button type="button" onClick={guide}><Icon name={trip?'map':'list-bullets'} size={16}/>{trip?'行程攻略':'成果笔记'}</button></li>}
          <li><button type="button" aria-label="资料收藏" onClick={materials}><Icon name="bookmark" size={16}/>资料收藏{!!materialCount&&<small>{materialCount}</small>}</button></li>
        </ul>
        <div className="qdesk-writing">{tools}</div>
      </aside>
    </div>
  </div>;
}
