import {useState} from 'react';
import {connectionId,type ConnectionChoice,type NoteConnection,type NoteDestination} from '../../../src/data/projections/noteConnections';
import type {WorkScope} from '../../../src/data/workNote';
import {NewScheduleTodo} from '../ScheduleTodoComposer';
import {I} from './common';
import './note-connections.css';

type Props={
  noteId:string;created:(day:string)=>void;initial:NoteConnection[];
  rows:ConnectionChoice[];links:NoteConnection[];change:(v:NoteConnection[])=>void;
  chooseOwner:(scope:WorkScope)=>void;owner?:WorkScope;open?:(target:NoteDestination)=>void;
};
export function RelatedProjects({rows,owner,chooseOwner}:Pick<Props,'rows'|'owner'|'chooseOwner'>){
  if(owner)return null;
  const projects=new Map(rows.filter(row=>row.scope).map(row=>[JSON.stringify(row.scope),row]));
  if(!projects.size)return null;
  return <div className="qnc-projects"><small>相关项目 · 整篇笔记仍属个人</small>
    {Array.from(projects,([id,{path:detail,scopePath:path=detail,scope}])=><button type="button" key={id}
      aria-label={'选择已有项目 '+path} onClick={()=>chooseOwner(scope!)}>
      <I n="folder"/><strong>{path}</strong><span>选为所属项目</span><I n="chevron-right" size={13}/>
    </button>)}</div>;
}

export function NoteConnections({rows,links,change,open,owner,chooseOwner,noteId,created,initial}:Props){
  const [query,search]=useState(''),[kind,filter]=useState(''),[limit,more]=useState(20);
  const keys=new Set(links.map(connectionId));
  const known=new Set(rows.map(row=>row.id));
  const missing=links.filter(link=>!known.has(connectionId(link)));
  const saved=new Set(initial.map(connectionId));
  const related=rows.filter(row=>row.intrinsic||keys.has(row.id));
  const words=query.normalize('NFKC').toLowerCase().trim().split(/\s+/u);
  const match=(row:ConnectionChoice)=>(!kind||kind===row.link.kind)&&
    words.every(term=>[row.title,row.path,row.when,row.status,row.assignee].join(' ').normalize('NFKC').toLowerCase().includes(term));
  const active=related.filter(match);
  const tasks=new Set(active.filter(row=>row.link.kind==='task').map(row=>row.id));
  const grouped=new Map<string,ConnectionChoice[]>();
  for(const row of active)if(row.parentTask&&tasks.has(row.parentTask)){
    const list=grouped.get(row.parentTask)??[];
    list.push(row);grouped.set(row.parentTask,list);
  }
  const priority=(row:ConnectionChoice)=>!owner||row.scope?.project!==owner.project?0:
    row.scope.sub===owner.sub?2:1;
  const matches=rows.filter(row=>!row.intrinsic&&!keys.has(row.id)&&match(row))
    .sort((a,b)=>priority(b)-priority(a)||Number(a.done)-Number(b.done));
  function remove(id:string){change(links.filter(link=>connectionId(link)!==id))}
  function line(row:ConnectionChoice,connected:boolean,parent?:ConnectionChoice){
    const pending=connected&&!row.intrinsic&&!saved.has(row.id);
    const schedule=row.link.kind==='schedule';
    const action=schedule?'日程':'任务';
    const title=action+' '+row.title+(row.when?' · '+row.when:'');
    return <div key={row.id} className="qnc-row" data-child={!!parent||undefined}>
      <button type="button" className="qnc-main" aria-label={(pending?'待确认':connected?'打开':'关联')+title}
        disabled={connected&&!open} onClick={()=>connected?open?.(row.target):change([...links,row.link])}>
        <I n={schedule?'calendar':'check-square'}/>
        <span><strong>{parent?[row.when,parent.title!==row.title&&row.title].filter(Boolean).join(' · '):row.title}</strong>
          {!parent&&<small>{[row.when,row.path,row.assignee].filter(Boolean).join(' · ')}</small>}
          {connected&&row.changeReason&&<small>退回原因 · {row.changeReason.slice(0,120)}</small>}</span>
        <small data-done={row.done}>{pending?'待确认':row.status}</small>{(!connected||open)&&<I n={connected?'chevron-right':'plus'} size={15}/>}
      </button>
      {connected&&keys.has(row.id)&&<button className="icon" type="button" title="移除关联" aria-label={'移除关联'+title}
        onClick={()=>remove(row.id)}><I n="close" size={15}/></button>}
    </div>;
  }
  return <div className="qnc-list">
    <RelatedProjects rows={related} owner={owner} chooseOwner={chooseOwner}/>
    <div className="workFilter">
      <label className="find"><I n="search"/><input value={query} placeholder="搜索任务、项目、执行者或日期" aria-label="搜索任务和日程"
        onChange={e=>{search(e.target.value);more(20)}}/></label>
      <select aria-label="关联类型" value={kind} onChange={e=>{filter(e.target.value);more(20)}}>
        <option value="">全部</option><option value="task">任务</option><option value="schedule">日程</option>
      </select>
    </div>
    <div className="qnc-heading"><h3>本篇关联 <small>{tasks.size} 项任务 · {active.length-tasks.size} 条日程</small></h3>
      <NewScheduleTodo sourceNoteId={noteId} zone={Intl.DateTimeFormat().resolvedOptions().timeZone}
        initialProject={owner?.project} initialSub={owner?.sub} onSaved={created}
        launcher={launch=><button type="button" className="hintAct" disabled={!open} onClick={launch}><I n="calendar-plus" size={15}/>新建日程</button>}/>
    </div>
    {!related.length&&!missing.length&&<p className="helper">还没有关联。可选择下方的任务或日程。</p>}
    {active.filter(row=>!row.parentTask||!grouped.has(row.parentTask)).map(row=>
      <div className="qnc-item" key={row.id}>{line(row,true)}{grouped.get(row.id)?.map(child=>line(child,true,row))}</div>)}
    {missing.map((link,index)=><div className="qnc-row" key={connectionId(link)}>
      <small className="grow">原{link.kind==='task'?'任务':'日程'}已不可用</small>
      <button type="button" aria-label={'移除失效关联 '+(index+1)} onClick={()=>remove(connectionId(link))}>移除关联</button>
    </div>)}
    {matches.length>0&&<h3>关联已有任务或日程</h3>}
    {!matches.length&&!active.length&&<p className="helper">{query||kind?'没有匹配项，试试其他关键词或类型。':'暂无其他任务或日程。'}</p>}
    {matches.slice(0,limit).map(row=>line(row,false))}
    {matches.length>limit&&<button type="button" className="hintAct" onClick={()=>more(limit+20)}>显示更多（剩余 {matches.length-limit} 项）</button>}
  </div>;
}
