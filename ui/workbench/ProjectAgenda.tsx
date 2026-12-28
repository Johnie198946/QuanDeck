import {useMemo,useState} from 'react';
import {useWorkdeck} from '../../src/state/WorkdeckContext';
import {createPortal} from 'react-dom';
import {Icon} from '../../src/components/ui/Icon';
import type {KnowledgeNote} from '../../src/data/knowledgeNotes';
import type {Snapshot} from '../../src/data/types';
import {deskDue} from '../../src/data/projections/projectDesk';
import {agendaPreview,type ProjectAppointment} from '../../src/data/projections/projectAgenda';
import {EditScheduleTodo,NewScheduleTodo} from './ScheduleTodoComposer';
import {ProgressDialog} from './ProjectProgress';
import type {OpenCollectionNote} from './ProjectSpaceCollection';
import './project-agenda.css';

type AgendaProps={rows:ProjectAppointment[];today:string;open:(key:string,at:number)=>void;task:(taskId:string,itemId?:string)=>void};
type Props=AgendaProps&{initialTask?:string;snapshot:Snapshot;selected?:string;notes:KnowledgeNote[];note:OpenCollectionNote};
const visit=(row:ProjectAppointment,open:AgendaProps['open'])=>open(row.slot.key,row.entry.dayEnd?row.slot.at-1:row.slot.at);

export function AgendaPreview({rows,today,open,all}:Omit<AgendaProps,'task'>&{all:()=>void}){
  const current=rows.filter(row=>row.date===today);
  if(!rows.length)return null;
  return <section className="qpa-preview" aria-label="项目日程">
    <div className="qdesk-subhead">
      <h2>{current.length?'今日日程':'近期日程'} <small>{current.length||''}</small></h2>
      <button className="qdesk-link" type="button" onClick={all}>全部日程 · {rows.length}<Icon name="chevron-right" size={13}/></button>
    </div>
    <ul>{agendaPreview(current.length?current:rows,today).map(row=><li key={row.slot.key}>
      <button type="button" onClick={()=>visit(row,open)}>
        <time dateTime={row.date}>{row.date===today?row.time.split(' – ')[0]:deskDue(row.date,today)}</time>
        <span><strong>{row.slot.title}</strong>
          <small>{[row.group,row.taskTitle&&row.taskTitle!==row.slot.title?row.taskTitle:row.taskTitle?'任务排期':'项目日程'].filter(Boolean).join(' · ')}</small>
        </span>
        <small data-done={row.entry.done||undefined}>{row.status}</small>
      </button>
    </li>)}</ul>
  </section>;
}

export function ProjectAgenda({rows,today,snapshot,initialTask,selected,notes,open,task,note}:Props){
  const focused=initialTask&&rows.find(row=>row.slot.taskId===initialTask);
  const [query,search]=useState(''),[filter,show]=useState(focused?'task':'');
  const currentFilter=filter==='task'&&!focused?'':filter;
  const [action,setAction]=useState<{kind:'edit'|'record';row:ProjectAppointment}>();
  const {toast}=useWorkdeck();
  const project=snapshot.project;
  const zone=project.timeZone||'Asia/Shanghai';
  const days=useMemo(()=>{
    const term=query.trim().toLocaleLowerCase();
    const byDate=new Map<string,ProjectAppointment[]>();
    for(const row of rows){
      const filter=currentFilter;
      if(filter==='task'&&row.slot.taskId!==initialTask||filter==='today'&&row.date!==today||filter==='done'&&!row.entry.done||filter==='open'&&row.entry.done||
        filter==='linked'&&!row.slot.taskId||filter==='direct'&&row.slot.taskId)continue;
      if(term&&![row.slot.title,row.group,row.taskTitle,row.date].some(s=>s?.toLocaleLowerCase().includes(term)))continue;
      const list=byDate.get(row.date)??[];
      list.push(row);byDate.set(row.date,list);
    }
    return [...byDate].sort(([a],[b])=>a<today&&b<today?b.localeCompare(a):
      Number(a<today)-Number(b<today)||a.localeCompare(b));
  },[rows,query,currentFilter,initialTask,today]);
  const linked=rows.filter(row=>row.slot.taskId).length;
  const close=()=>setAction(undefined);
  return <div className="qpw qpa">
    <div className="qpw-toolbar">
      <div>
        <select aria-label="筛选项目日程" value={currentFilter} onChange={e=>show(e.target.value)}>
          {focused&&<option value="task">任务 · {focused.taskTitle}</option>}
          <option value="">全部日程 · {rows.length}</option>
          <option value="today">今天</option><option value="open">未完成</option><option value="done">已完成</option>
          <option value="linked">关联任务 · {linked}</option><option value="direct">独立日程 · {rows.length-linked}</option>
        </select>
      </div>
      <div>
        <label className="qpw-search"><Icon name="search" size={16}/>
          <input type="search" aria-label="搜索日程或任务" placeholder="搜索日程或任务" value={query} onChange={e=>search(e.target.value)}/>
        </label>
        <NewScheduleTodo initialTask={currentFilter==='task'?initialTask:undefined} initialProject={project.id} initialSub={selected} projectEvent
          zone={zone} onSaved={date=>{show('');search('');toast('已加入 '+date+' 的日程');}}/>
      </div>
    </div>
    {!days.length&&<div className="qpw-empty" role="status">
      {filter||query?<><p>没有匹配的日程</p><button type="button" className="qdesk-link" onClick={()=>{show('');search('')}}>清除筛选</button></>:
        <p>添加会议或提醒，也可以在首页把已有日程关联到这个项目。</p>}
    </div>}
    {days.map(([date,list])=><section className="qpa-day" key={date}>
      <h2><time dateTime={date}>{deskDue(date,today)}</time><small>{list.length} 项</small></h2>
      <ul>{list.map(row=>{
        const {slot,entry}=row;
        const latest=entry.progress?.filter(p=>!p.source).at(-1);
        return <li key={slot.key} data-agenda-key={slot.key}>
          <time dateTime={new Date(slot.at).toISOString()}>{row.time}</time>
          <div className="qpa-content">
            <button type="button" className="qpa-name" aria-label={'查看日程 '+slot.title} onClick={()=>visit(row,open)}>
              <strong>{slot.title}</strong><small data-done={entry.done||undefined}>{row.status}</small>
            </button>
            <div>{row.group&&<span>{row.group}</span>}
              {slot.taskId?<button type="button" className="qpa-parent" onClick={()=>task(slot.taskId!,row.workItemId)}
                aria-label={'打开关联任务 '+row.taskTitle}><Icon name="check-square" size={14}/>{row.taskTitle}</button>:<span>独立日程</span>}
            </div>
            {latest&&<p>{latest.text}</p>}
          </div>
          <div className="qpa-tools">
            <button type="button" aria-label={'日程进展 · '+slot.title} title="查看或记录本次日程进展" onClick={()=>setAction({kind:'record',row})}>
              <Icon name="pencil" size={15}/>进展</button>
            {!entry.done&&<button type="button" aria-label={'编辑日程 · '+slot.title} onClick={()=>setAction({kind:'edit',row})}>
              <Icon name="calendar" size={15}/>编辑</button>}
          </div>
        </li>;
      })}</ul>
    </section>)}
    {action?.kind==='edit'&&<EditScheduleTodo zone={zone} entry={action.row.entry} close={close}/>}
    {action?.kind==='record'&&createPortal(<ProgressDialog projects={[snapshot]} notes={notes} origin={{kind:'project'}}
      initial={{projectId:project.id,taskId:action.row.slot.taskId??'',slot:action.row.slot}} onOpenNote={note} onDismiss={close}/>,document.body)}
  </div>;
}
