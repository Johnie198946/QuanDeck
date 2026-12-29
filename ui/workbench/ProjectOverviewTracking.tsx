import {DecisionOrigin} from './DiscussionPanel';
import {useState} from 'react';
import {createPortal} from 'react-dom';
import {ConfirmDialog} from '../../src/components/ui/ConfirmDialog';
import {Icon} from '../../src/components/ui/Icon';
import type {Snapshot} from '../../src/data/types';
import {logKinds,type ProjectLogEntry,type LogKind} from '../../src/data/projectLog';
import {isDiscarded} from '../../src/data/taskClosure';
import type {ProjectBranch} from '../../src/data/projections/projectBranches';
import {deskDue,type ProjectStep} from '../../src/data/projections/projectDesk';
import type {ProjectFacts} from '../../src/data/projections/projectPortfolio';
import {ProjectRiskDialog} from './ProjectHealth';
import {milestoneRows} from './ProjectSpaceMilestones';
import {ProjectSpacePlanning} from './ProjectSpacePlanning';

type Context={snapshot:Snapshot;today:string};
export function OverviewMilestones({snapshot,today,branches,open,create,timeline}:Context&{
  branches:ProjectBranch[];open:(id:string,item?:string)=>void;create:()=>void;timeline:()=>void;
}){
  const [picker,pick]=useState<string>();
  const [planning,plan]=useState<ProjectBranch>();
  const [expanded,expand]=useState(false);
  const eligible=branches.filter(b=>!isDiscarded(b.task.manualClosure));
  const marked=milestoneRows(snapshot,eligible).sort((a,b)=>Number(a.branch.tone==='done')-Number(b.branch.tone==='done'));
  const selected=eligible.find(b=>b.key===picker);
  return <section className="qpf-keydates" aria-label="项目里程碑">
    <div className="qdesk-subhead"><h2>里程碑{!!marked.length&&<small> {marked.length}</small>}</h2>
      {eligible.length?<button type="button" className="qdesk-link" onClick={()=>pick('')} aria-haspopup="dialog">
        <Icon name="plus" size={15}/>设置里程碑</button>:
        <button type="button" className="qdesk-link" onClick={create}>先建任务<Icon name="chevron-right" size={13}/></button>}
    </div>
    {!marked.length?<p>把验收、上线等关键任务标为里程碑，完成后仍可查看。</p>:<>
      <ul>{(expanded?marked:marked.slice(0,4)).map(({branch,plan})=>{
        const date=plan.end||plan.start;
        const done=branch.tone==='done';
        return <li key={branch.key}>
          <button type="button" data-done={done||undefined} onClick={()=>open(branch.taskId,branch.itemId)} aria-label={'查看里程碑 '+branch.title}>
            {done?<Icon name="check-circle" size={15}/>:<i/>}
            <span>{branch.title}</span>
            <small data-late={!done&&!!plan.end&&plan.end<today||undefined}>
              {[date?deskDue(date,today)+(plan.end?'':' 开始'):!done?'日期待定':'',done?'已完成':plan.end&&plan.end<today?'逾期':''].filter(Boolean).join(' · ')}
            </small>
          </button>
        </li>;
      })}</ul>
      {marked.length>4&&<button type="button" className="qdesk-link" aria-expanded={expanded} onClick={()=>expand(!expanded)}>
        {expanded?'收起':'另有 '+(marked.length-4)+' 个里程碑'}</button>}
      <button type="button" className="qdesk-link" onClick={timeline}>在时间线上查看<Icon name="chevron-right" size={13}/></button>
    </>}
    {picker!==undefined&&createPortal(<ConfirmDialog title="设置里程碑" className="qscope-dialog"
      text="选择关键任务，再确认日期和里程碑标记。取消标记会保留原任务。" confirmLabel="确认排期"
      confirmDisabled={!selected} onClose={()=>pick(undefined)} onConfirm={()=>{if(selected){pick(undefined);plan(selected);}}}>
      <select aria-label="选择里程碑任务" autoFocus value={picker} onChange={e=>pick(e.target.value)}>
        <option value="">选择任务</option>
        {eligible.map(b=><option key={b.key} value={b.key}>
          {[b.parentTitle,b.title,b.tone==='done'&&'已完成',marked.some(x=>x.branch.key===b.key)&&'已标记'].filter(Boolean).join(' · ')}
        </option>)}
      </select>
    </ConfirmDialog>,document.body)}
    {planning&&createPortal(<ProjectSpacePlanning branch={planning} proposed={{milestone:true}} onClose={()=>plan(undefined)}/>,document.body)}
  </section>;
}

export function OverviewFollowUp({snapshot,today,facts,open}:Context&{facts:ProjectFacts;open:(step:ProjectStep)=>void}){
  const [log,record]=useState<{entry?:ProjectLogEntry;kind?:LogKind}>();
  const tracked=new Set(facts.log.map(item=>item.taskId));
  const alerts=facts.flags.flatMap(({step,label})=>step&&(step.late||step.card.state==='blocked'||
    facts.target&&step.due&&step.due>facts.target)&&!tracked.has(step.card.taskId)?[{step,label}]:[]);
  return <section className="qpf-watch" aria-label="风险与决策">
    <div className="qdesk-subhead"><h2>风险与决策</h2>
      <div>
        <button type="button" className="qdesk-link" onClick={()=>record({kind:'risk'})}><Icon name="plus" size={15}/>登记风险</button>
        <button type="button" className="qdesk-link" onClick={()=>record({kind:'decision'})}>记录决策</button>
      </div>
    </div>
    {!!alerts.length&&<ul aria-label="待关注任务">{alerts.slice(0,3).map(({step,label})=>
      <li key={step.card.key}><button type="button" onClick={()=>open(step)}>
        <Icon name="alert" size={16}/><span><strong>{step.card.title}</strong>
          <small>{[label,step.card.ownerName,step.due&&deskDue(step.due,today)+' 截止'].filter(Boolean).join(' · ')}</small></span>
        <Icon name="chevron-right" size={15}/>
      </button></li>)}</ul>}
    {!!facts.log.length&&<ul>{facts.log.map(entry=><li key={entry.id} data-log-id={entry.id}>
      <button type="button" onClick={()=>record({entry})}><span><strong>{entry.subject}</strong>
        <small>{[logKinds[entry.kind],entry.owner,entry.due&&deskDue(entry.due,today)+' 截止',entry.taskId&&snapshot.tasks[entry.taskId]?.title].filter(Boolean).join(' · ')}</small>
        {!!entry.action&&<small>{entry.action}</small>}
      </span><Icon name="chevron-right" size={15}/></button>
      <DecisionOrigin snapshot={snapshot} id={entry.id}/>
    </li>)}</ul>}
    {!alerts.length&&!facts.log.length&&!facts.resolved.length&&<p>逾期和受阻的任务会在这里提醒你。也可以记录待定事项，指定负责人和跟进日期。</p>}
    {!!facts.resolved.length&&<details>
      <summary>已处理 · {facts.resolved.length}</summary>
      <ul>{facts.resolved.map(entry=><li key={entry.id} data-log-id={entry.id}>
        <button type="button" onClick={()=>record({entry})}>
          <span><strong>{entry.subject}</strong><small>{entry.resolution}</small></span>
          <Icon name="chevron-right" size={15}/>
        </button>
        <DecisionOrigin snapshot={snapshot} id={entry.id}/>
      </li>)}</ul>
    </details>}
    {log&&<ProjectRiskDialog snapshot={snapshot} entry={log.entry} initialKind={log.kind} close={()=>record(undefined)}/>}
  </section>;
}
