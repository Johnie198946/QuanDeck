import {useId,useLayoutEffect,useRef,type ReactNode} from 'react';
import {ProgressTrail} from '../../../ui/workbench/ProgressTrail';
import {ExperienceHint} from '../../../ui/workbench/ExperienceHint';
import {ProgressCount} from '../projects/ProgressControls';
import {ModalDialog,DialogCloseButton} from '../ui/ModalDialog';
import {Icon} from '../ui/Icon';
import type {AgendaEntry} from '../../data/agendaSchedule';
import {ProjectMemoryButton} from '../projects/ProjectMemoryDialog';
import type {Snapshot} from '../../data/types';
import './agenda-progress.css';

type Props={
  entry:AgendaEntry; rows:{entry:AgendaEntry}[]; date:string; project?:Snapshot;
  select:(key:string)=>void;onClose:()=>void;children:ReactNode;
  experience?:{projectId?:string;sourceId?:string;text:string};
};
function projectOf(row:AgendaEntry){
  return row.linkedTask?.project??row.association?.projectId??('projectId' in row?row.projectId:undefined);
}
function sourceKey(row:AgendaEntry){
  const project=projectOf(row);
  return !project&&'noteId' in row?'note:'+row.noteId:JSON.stringify([project,row.subproject]);
}
// Use identity to group only consecutive subprojects. A slash in a personal
// note title is ordinary text. Keep the complete source as the accessible name.
function sourceLabels(groups: AgendaEntry[][]) {
  const roots = groups.map(([row]) => {
    const project = projectOf(row);
    const suffix = row.subproject && ' / ' + row.subproject;
    const title = suffix && row.source.endsWith(suffix) ? row.source.slice(0, -suffix.length) : row.source;
    return { project, title, sub: suffix && title !== row.source ? row.subproject : undefined };
  });
  return roots.map(({project,title,sub}, i) => {
    const same = (n: number) => project && roots[n]?.project === project && roots[n].title === title;
    const grouped = same(i - 1) || same(i + 1);
    return { heading: grouped && !same(i - 1) ? title : undefined, label: grouped ? sub || '项目日程' : undefined };
  });
}

export function AgendaProgressDialog({entry,rows,date,project,select,onClose,experience,children}:Props){
  const heading=useRef<HTMLDivElement>(null);
  const titleId=useId(),tree=useRef<HTMLDivElement>(null);
  const sources=new Map<string,AgendaEntry[]>();
  for(const {entry:item} of rows){
    if(item.cancelled && item.key!==entry.key)continue;
    const key=sourceKey(item),items=sources.get(key)??[];
    if(!items.some(row=>row.key===item.key))items.push(item);
    sources.set(key,items);
  }
  const selected=sourceKey(entry);
  const labels=sourceLabels([...sources.values()]);
  const taskId=entry.linkedTask?.task??entry.association?.taskId??('taskId' in entry?entry.taskId:undefined);
  const all=[...sources.values()].flat().filter(row=>!row.cancelled);
  useLayoutEffect(()=>{
    const active=tree.current?.querySelector<HTMLButtonElement>('.q-work-progress-tasks button[aria-pressed=true]');
    if(active && tree.current){
      const a=active.getBoundingClientRect(),b=tree.current.getBoundingClientRect();
      if(a.top<b.top||a.bottom>b.bottom)tree.current.scrollTop+=a.top-b.top-44;
    }
  },[entry.key]);
  return <ModalDialog className="q-work-progress-dialog qh-agenda-dialog qa-progress" aria-labelledby={titleId}
    onDismiss={onClose} dismissOnBackdrop>
    <div className="q-progress-layout" data-extended>
      <div className="q-progress-project">
        <div className="q-progress-overview">
          <div className="q-progress-eyebrow">日程进展
            {project && taskId && <ProjectMemoryButton snapshot={project} taskId={taskId}/>}
          </div>
          <div className="q-progress-select"><strong>{Number(date.slice(5,7))} 月 {Number(date.slice(8))} 日</strong></div>
          <ProgressCount done={all.filter(row=>row.done).length} total={all.length} label="当日日程完成度"/>
        </div>
        <div className="q-progress-tree" role="group" aria-label="当天的项目与笔记" ref={tree}>
          {[...sources].map(([key,items],index)=><div key={key} data-selected={key===selected}>
            {labels[index].heading && <div className="qa-group-name">{labels[index].heading}</div>}
            <button type="button" className="q-progress-branch" aria-pressed={key===selected}
              aria-label={(items[0].source||'个人日程')+'，已完成 '+items.filter(row=>row.done).length+' / '+items.length} title={items[0].source}
              onClick={()=>{if(key!==selected)select((items.find(row=>!row.done)??items[0]).key);}}>
              <Icon name={key===selected?'chevron-down':'chevron-right'} size={15}/>
              <span>{labels[index].label?<><span className="qa-group-short">{labels[index].label}</span>
                <span className="qa-group-full">{items[0].source}</span></>:items[0].source||'个人日程'}</span><small>{items.filter(row=>row.done).length}/{items.length}</small>
            </button>
            {key===selected && <div className="q-work-progress-tasks" role="group" aria-label="切换日程">
              {items.map(row=><button key={row.key} type="button" title={row.title} aria-pressed={row.key===entry.key}
                onClick={()=>select(row.key)}>
                <i aria-hidden="true" data-done={row.done}>{row.done && <Icon name="check" size={10}/>}</i>
                <span>{row.title}</span>
                {items.length>1&&<small aria-hidden="true">{row.dayEnd?'全天':new Date(row.at).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',hourCycle:'h23'})}</small>}
              </button>)}
            </div>}
          </div>)}
        </div>
        <ProgressTrail done={all.filter(row=>row.done).length} total={all.length}/>
      </div>
      <div className="q-progress-page">
        <header><span title={entry.source}><Icon name={'noteId' in entry?'pencil':'folder'} size={15}/>
          <span className="qa-breadcrumb">{entry.source}</span><span className="qa-current-title">{entry.title}</span></span>
          <DialogCloseButton label="关闭详情" onClick={onClose}/></header>
        <div className="q-progress-body" ref={heading} key={entry.key} onScroll={event=>{
          const body=event.currentTarget;
          body.toggleAttribute('data-reading',body.scrollTop > (body.firstElementChild?.clientHeight ?? 48) + 10);
        }}>
          <h2 id={titleId} tabIndex={-1}>{entry.title}</h2>
          {experience && <ExperienceHint host={heading} selector="h2" titleSelector="h2" title={entry.title} {...experience}/>}
          {children}
        </div>
      </div>
    </div>
  </ModalDialog>;
}
