import {useId,useRef} from 'react';
import {FlowTrace} from '../../src/components/projects/FlowArt';
import {Icon} from '../../src/components/ui/Icon';
import {TaskPriorityPill} from '../../src/components/ui/TaskPriorityPill';
import {canPlanOwner} from '../../src/data/subprojects';
import {boardStates} from '../../src/data/projections/homeBoardData';
import {deskDue} from '../../src/data/projections/projectDesk';
import {moveTo,type WorkItem,type Lane} from '../../src/data/projections/projectWork';
import {projectFolderColor} from './projectCoverColors';
import type {WorkActions} from './ProjectWorkActions';

export type ItemProps={item:WorkItem;actions:WorkActions};
export const laneLabels={...boardStates,blocked:'受阻'} as const;
export function WorkIcon({state}:{state:Lane}){
  return <i className="qpw-indicator" data-status={state} aria-hidden="true">
    {state==='done'?<Icon name="check" size={11}/>:state==='blocked'?'!':null}
  </i>;
}

export function ProjectSource({item,open}:{item:WorkItem;open:(id:string)=>void}){
  return <button type="button" className="qpw-source" onClick={()=>open(item.project.id)} title={item.project.name}
    aria-label={'进入项目 '+item.project.name}>
    <i style={{background:projectFolderColor(item.project.id,item.project.color)}}/><span>{item.project.name}</span>
  </button>;
}

export function WorkDate({item,actions,range=false,compact=false}:ItemProps&{range?:boolean;compact?:boolean}){
  const {end,start,today,card,task,active}=item;
  const label=(!range||!start||end===start)?end?deskDue(end,today):start?deskDue(start,today)+'开始':'未排期':
    deskDue(start,today)+(end?' – '+deskDue(end,today):'开始');
  const action=active&&task?'调整排期':'查看任务日期';
  const display=!end&&!start?(item.appointments?.length?'今日日程':!active?'—':label):label;
  return <button type="button" data-late={item.step.late||undefined} className="qpw-date" title={action+' · '+[start,end].filter(Boolean).join(' – ')}
    aria-label={action+' · '+card.title+'，'+label} onClick={()=>active&&task?actions.plan(item):actions.open(item)}>
    {(!compact||!end)&&<Icon name="calendar" size={14}/>}
    {item.step.late&&<span className="qpw-late">逾期</span>}<span>{display}</span>
  </button>;
}

export function WorkOwner({item,actions}:ItemProps){
  const {owner,card,task}=item;
  const editable=task&&canPlanOwner(item.snapshot,task.id);
  return <button type="button" className="qpw-owner" data-self={owner==='我'||undefined} aria-label={'执行人 '+owner+' · '+card.title} title={editable?'调整任务负责人':owner}
    onClick={()=>actions.owner(item)}>
    <i data-agent={card.owners.includes('agent')||undefined}>{card.owners.includes('agent')?<Icon name="plane" size={14}/>:owner==='待分派'?<Icon name="user" size={13}/>:Array.from(owner)[0]}</i>
    {owner!=='我'&&<span>{owner}</span>}
  </button>;
}

export function WorkPriority({item,actions}:ItemProps){
  return <button type="button" className="qpw-priority" onClick={()=>item.active?actions.plan(item):actions.open(item)}
    aria-label={'优先级 '+(item.card.priority??'未设置')+' · '+item.card.title}>
    {item.card.priority?<TaskPriorityPill priority={item.card.priority}/>:<span>未设置</span>}
  </button>;
}

export function WorkMenu({item,actions,status=false}:ItemProps&{status?:boolean}){
  const menu=useId(),panel=useRef<HTMLDivElement>(null);
  const close=()=>panel.current?.hidePopover();
  const {card,task,snapshot,active}=item;
  const moves=(['pending','running','blocked','done'] as Lane[]).filter(state=>{
    const change=moveTo(item,state);
    return change.type!=='unchanged'&&change.type!=='details';
  });
  const label=card.taskStatus??(item.needsMe&&item.handoff.needsMe&&card.attention?.kind!=='review'?item.handoff.label:card.state==='blocked'?'受阻':card.parallelPhase || item.step.status);
  return <>
    <button type="button" popoverTarget={menu} aria-label={(status?'任务状态 '+label+' · ':'任务操作 · ')+card.title}
      title={status?label:'任务操作'} className={status?'qpw-status':'qpw-more'} disabled={actions.busy===item.key}>
      {status?<><WorkIcon state={card.state}/><span>{label}</span><Icon name="chevron-down" size={12}/></>:
        <svg viewBox="0 0 20 20" aria-hidden="true" fill="currentColor" width="17" height="17">
          <circle cx="4" cy="10" r="1.4"/><circle cx="10" cy="10" r="1.4"/><circle cx="16" cy="10" r="1.4"/>
        </svg>}
    </button>
    <div id={menu} ref={panel} popover="auto" className="qdesk-menu qpw-menu" aria-label="任务选项">
      {!moves.length&&<button type="button" onClick={()=>{close();actions.open(item)}}><Icon name="arrow-right" size={15}/>{item.needsMe?'打开并处理':'打开详情'}</button>}
      {moves.map(state=><button key={state} type="button" onClick={()=>{close();void actions.move(item,state)}}>
        <WorkIcon state={state}/>{!active?'重新打开':state==='blocked'?'标记受阻':state==='done'?'完成任务':'移至'+laneLabels[state]}
      </button>)}
      {!!task&&active&&<>
        <button type="button" onClick={()=>{close();actions.plan(item)}}><Icon name="calendar" size={15}/>调整排期</button>
        {canPlanOwner(snapshot,task.id)&&<button type="button" onClick={()=>{close();actions.owner(item)}}><Icon name="user" size={15}/>调整负责人</button>}
        {!!snapshot.projectPlanning?.subprojects?.length&&<button type="button" onClick={()=>{close();actions.phase(item)}}><Icon name="folder" size={15}/>移动到子项目</button>}
      </>}
      {!!moves.length&&<button type="button" onClick={()=>{close();actions.open(item)}}><Icon name="arrow-right" size={15}/>打开详情</button>}
    </div>
  </>;
}

export function WorkTitle({item,actions,details,board=false}:ItemProps&{details?:string;board?:boolean}){
  const {card}=item;
  const replies=card.parallelReceipts;
  const received=replies && '已回复 '+replies.filter(Boolean).length+' / '+replies.length;
  const description=[card.parallelPhase||item.step.status,received,item.owner,card.priority,card.project,card.subproject,item.due].filter(Boolean).join('，');
  return <button className={board?'qpw-card-title':'qpw-title'} type="button" data-open-work data-home-card={card.key}
    aria-label={'查看任务 '+card.title} aria-description={description} title={card.title} aria-haspopup="dialog" onClick={()=>actions.open(item)}>
    <strong>{item.plan.milestone&&<i className="qpw-diamond" title="里程碑" aria-label="里程碑"/>}{card.title}</strong>
    {replies && <span className="qpw-receipts"><FlowTrace receipts={replies}/>{received}</span>}
    {details&&<small title={details}>{details}</small>}
  </button>;
}
