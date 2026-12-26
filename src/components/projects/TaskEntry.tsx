import {useMemo,type ReactNode} from 'react';
import {explicitTasks,taskMatches} from '../../data/noteTaskIdentity';
import type {KnowledgeNote} from '../../data/knowledgeNotes';
import type {Snapshot} from '../../data/types';
import {activityLabel,taskTimingLabel,writingDirectory,type WorkTarget} from '../../data/projections/workWriting';
import {Icon} from '../ui/Icon';
import './task-entry.css';

/** Titles are hints in the creation dialog. In a note only the approved
 * source or explicit link can replace Send with an action on the original. */
export function useExistingTasks(snapshot:Snapshot|undefined,goal:string,sub?:string|null,note?:KnowledgeNote){
  const matches=useMemo(()=>snapshot?taskMatches(snapshot,goal,{sub,noteId:note?.id,
    linked:note&&explicitTasks(note,snapshot.project.id)},!note):[],[snapshot,goal,sub,note]);
  const found=matches.length>0;
  const directory=useMemo(()=>snapshot&&found?writingDirectory([snapshot],[]).tasks:[],[snapshot,found]);
  return directory.filter(row=>matches.some(t=>t.id===row.task));
}

export function taskContext(row:WorkTarget){
  return [row.group,row.assignee,taskTimingLabel(row)].filter(Boolean).join(' · ');
}

// The same row opens an existing task, or explicitly references it in a batch.
// No second source of status, deadlines, agent runs or completion counts.
export function TaskEntry({row,index,action,disabled,onSelect,children,updated}:{
  row:WorkTarget;index?:number;action?:string;disabled?:boolean;onSelect:(row:WorkTarget)=>void;
  children?:ReactNode;updated?:boolean;
}){
  const meta=taskContext(row);
  const label=activityLabel(row);
  return <button type="button" className="qd-task-entry" disabled={disabled}
    data-tone={row.done?'done':row.reply&&!row.reply.confirmed||row.changeReason?'attention':row.running?'running':undefined}
    title={[row.title,meta,label].join(' · ')} onClick={()=>onSelect(row)}>
    <span className="qd-entry-mark" aria-hidden="true">{index===undefined?
      <Icon name="check-square" size={16}/>:String(index+1).padStart(2,'0')}</span>
    <span className="qd-entry-text">
      {updated&&<small className="qd-entry-change">发送后有更新</small>}
      <strong>{row.title}</strong>
      <small>{meta}</small>
      {children}
    </span>
    <span className="qd-entry-state">{label}</span>
    {action&&<span className="qd-entry-action">{action}</span>}
    <Icon name="chevron-right" size={14}/>
  </button>;
}

export function ExistingTasks({rows,hint,busy,open}:{
  rows:WorkTarget[];hint:string;busy:boolean;open:(taskId:string)=>void;
}){
  if(!rows.length)return null;
  return <section className="qd-existing-tasks" aria-label="已有任务">
    <p role="status">{hint}</p>
    {rows.map(row=><TaskEntry key={row.key} row={row} action="打开原任务" disabled={busy} onSelect={t=>open(t.task)}/>)}
  </section>;
}
