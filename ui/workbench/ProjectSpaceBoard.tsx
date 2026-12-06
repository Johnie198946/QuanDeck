import {TaskCardConfirmation} from '../../src/components/ui/TaskCardConfirmation';
import {DeleteWorkButton} from '../../src/components/projects/DeleteWorkButton';
import { TaskPriorityPill } from '../../src/components/ui/TaskPriorityPill';
import {useMemo, useState} from 'react';
import {Icon} from '../../src/components/ui/Icon';
import {executionStage} from '../../src/data/executionProgress';
import {ActiveProgress} from '../../src/components/ui/ActiveProgress';
import type {ProjectBranch} from './projectBranches';
import {projectSpaceExecutionState, ProjectSpaceTaskOwner} from './ProjectSpaceTasks';
import {ProjectSpaceTaskStream} from './ProjectSpaceTaskStream';
import {planningTask as readPlan} from '../../src/data/projectPlanning';
import type {ProductAttention} from '../../src/data/productAttention';
import {ProjectSpacePlanning} from './ProjectSpacePlanning';
import './project-space-board.css';

const lanes = [
  {id:'queued', label:'待开始'}, {id:'running', label:'执行中'},
  {id:'attention', label:'待处理'}, {id:'closed', label:'已完成'},
] as const;
type Lane = typeof lanes[number]['id'];

function taskLane(branch:ProjectBranch):Lane {
  const state=projectSpaceExecutionState(branch);
  if (branch.tone==='done' || state.label==='已取消' || branch.task.manualClosure) return 'closed';
  if (state.running) return 'running';
  if (branch.tone==='warning' || branch.tone==='interrupted' || branch.node.bucket==='attention'
    || ['待授权','待回复','已暂停','执行中断','执行失败','本轮已结束'].includes(state.label)) return 'attention';
  return 'queued';
}

function TaskCard({branch,open,reminders=0}:{branch:ProjectBranch;open:()=>void;reminders?:number}) {
  const {label,running}=projectSpaceExecutionState(branch);
  const detail=branch.row.session?.waitingQuestion || branch.row.problem || branch.detail || branch.item?.expected || branch.task.brief?.background;
  const plan=readPlan(branch.row.snapshot,branch.taskId,branch.itemId);
  const card=<button type="button" className="qsb-card" aria-haspopup="dialog" data-project-task-id={branch.taskId} data-project-item-id={branch.itemId} onClick={open}>
    {branch.parentTitle && <span className="qsb-parent">{branch.parentTitle}</span>}
    <strong>{branch.title}{reminders>0&&<span className="qspace-count" aria-label={reminders+' 项待处理'}>{reminders}</span>}</strong>
    {detail && detail!==branch.title && detail!==label && <span className="qsb-description">{detail}</span>}
    <span className="qsb-card-meta"><ProjectSpaceTaskOwner branch={branch}/></span>
    {running && <ActiveProgress name={branch.title} value={branch.percent} total={100} text={branch.percent == null ? executionStage(branch.row.session?.step?.label) : undefined}/>}
    {(plan.priority||plan.milestone||plan.end) && <span className="qsb-card-plan">
      <TaskPriorityPill priority={plan.priority}/>
      {plan.milestone&&<span>里程碑</span>}
      {plan.end&&<span className="qsb-deadline"><Icon name="calendar" size={12}/>{plan.end} 截止</span>}
    </span>}
  </button>;
  return running ? <div className="qsb-stream-card">{card}<ProjectSpaceTaskStream branch={branch}/></div> : card;
}

export function ProjectSpaceBoard({branches,reminders,onOpen,onCreate}:{branches:ProjectBranch[];reminders:ProductAttention[];onOpen:(key:string)=>void;onCreate:()=>void}) {
  const [mode,setMode]=useState<'board'|'list'>('board');
  const [query,setQuery]=useState('');
  const [owner,setOwner]=useState('');
  const [planKey,setPlanKey]=useState<string>();
  const editBranch=branches.find(branch=>branch.key===planKey);
  const [order,setOrder]=useState('project');
  const [filtersOpen,setFiltersOpen]=useState(false);
  const owners=useMemo(()=>Array.from(new Set(branches.map(b=>b.node.owner || b.row.agent).filter(Boolean))).sort(),[branches]);
  const visible=useMemo(()=>{
    const term=query.trim().toLocaleLowerCase();
    const matches=branches.filter(b=>(!owner || owner===(b.node.owner || b.row.agent)) &&
      (!term || [b.title,b.parentTitle,b.node.owner,b.row.agent,b.detail,projectSpaceExecutionState(b).label].filter(Boolean).join(' ').toLocaleLowerCase().includes(term)));
    if(order==='recent') matches.sort((a,b)=>b.row.at.localeCompare(a.row.at));
    const plan=(b:ProjectBranch)=>readPlan(b.row.snapshot,b.taskId,b.itemId);
    if(order==='due') matches.sort((a,b)=>(plan(a).end || '9999').localeCompare(plan(b).end || '9999'));
    if(order==='priority') matches.sort((a,b)=>(plan(a).priority || 'Z').localeCompare(plan(b).priority || 'Z'));
    return matches;
  },[branches,query,owner,order]);
  return <section className="qsb" aria-label="任务进展">
    <div className="qsb-heading"><h2>任务进展 <small className="qspace-count">{branches.length}</small></h2>
      <div className="qsb-tools">
        <button type="button" className="qsb-new" onClick={onCreate}><Icon name="plus" size={14}/>新建任务</button>
        <label className="qsb-search"><Icon name="search" size={14}/><input type="search" aria-label="搜索任务" placeholder="搜索任务" value={query} onChange={e=>setQuery(e.target.value)}/></label>
        <button type="button" className="qsb-filter" aria-label="任务筛选与排序" title="任务筛选与排序" data-applied={!!owner || order!=='project'} aria-expanded={filtersOpen} onClick={()=>setFiltersOpen(!filtersOpen)}>
          <Icon name="sliders" size={16}/>
        </button>
        <div className="qsb-views" role="group" aria-label="任务显示方式">
          <button type="button" aria-pressed={mode==='board'} onClick={()=>setMode('board')}><Icon name="table" size={14}/>看板</button>
          <button type="button" aria-pressed={mode==='list'} onClick={()=>setMode('list')}><Icon name="list-bullets" size={14}/>列表</button>
        </div>
      </div>
    </div>
    {filtersOpen && <div className="qsb-filter-fields">
      <label>执行人<select aria-label="执行人" value={owner} onChange={e=>setOwner(e.target.value)}>
        <option value="">所有执行人</option>{owners.map(person=><option key={person}>{person}</option>)}</select></label>
      <label>排序<select aria-label="排序" value={order} onChange={e=>setOrder(e.target.value)}>
        <option value="project">项目顺序</option><option value="recent">最近活动优先</option><option value="due">结束日期优先</option><option value="priority">优先级优先</option></select></label>
    </div>}
    {!visible.length ? <div className="qsb-empty">{branches.length?'没有匹配的任务':'项目里还没有任务。'}{branches.length>0 && <button type="button" onClick={()=>{setQuery('');setOwner('');}}>清除筛选</button>}</div> :
      <div className="qsb-lanes" data-mode={mode}>{lanes.map(lane=>{
        const rows=visible.filter(b=>taskLane(b)===lane.id);
        const label=lane.id==='closed' && rows.some(b=>b.tone!=='done')?'已结束':lane.label;
        return <section className="qsb-lane" data-status={lane.id} key={lane.id} aria-label={label}>
          <h3><i aria-hidden="true"/>{label}<small>{rows.length}</small></h3>
          {rows.length ? rows.map(b=><div key={b.key} className="qsb-card-wrap"><TaskCard branch={b} open={()=>onOpen(b.key)}
            reminders={reminders.filter(r=>r.taskId===b.taskId && r.itemId===b.itemId).length}/>
            <TaskCardConfirmation snapshot={b.row.snapshot} taskId={b.taskId} itemId={b.itemId}/>
            <DeleteWorkButton projectId={b.projectId} taskId={b.taskId} workItemId={b.itemId} title={b.title} className="qsb-delete"/>
            <button type="button" className="qsb-plan-toggle" aria-label={'编辑排期：'+b.title} title="编辑排期与优先级" onClick={()=>setPlanKey(b.key)}><Icon name="sliders" size={13}/></button>
          </div>) : <p className="qsb-lane-empty">暂无任务</p>}
        </section>;
      })}</div>}
    {editBranch && <ProjectSpacePlanning key={editBranch.key} branch={editBranch} onClose={()=>setPlanKey(undefined)}/>}
  </section>;
}
