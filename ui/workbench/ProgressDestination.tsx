import {useMemo,useState} from 'react';
import {inScope,type WorkTarget} from '../../src/data/projections/workWriting';
import {sameSlot,whenLabel,type Occurrence,type ProgressSlot} from '../../src/data/projections/progressTargets';
import type {WorkScope,WorkUpdate} from '../../src/data/workNote';
import {dateInZone} from '../../src/data/timeline';
import {scheduleDate} from '../../src/data/scheduleOccurrence';
import {WorkLinkPicker,type LinkOption} from './WorkLinkPicker';
import './progress-destination.css';

export function fromNote(o:Occurrence,noteId?:string){
  return !!noteId&&(o.slot.noteId===noteId||o.entry.sourceNoteId===noteId||
    !!o.entry.progress?.some(p=>p.progressOrigin?.noteId===noteId));
}
export function orderedTasks(tasks:WorkTarget[],rows:Occurrence[],owner?:WorkScope,noteId?:string){
  const related=new Set(rows.filter(o=>fromNote(o,noteId)).map(o=>o.task));
  return tasks.map(t=>({t,rank:related.has(t.key)||noteId&&t.progress.some(p=>p.noteId===noteId)?0:inScope(t,owner)?1:2}))
    .sort((a,b)=>a.rank-b.rank||Number(a.t.done)-Number(b.t.done));
}
export function scheduleOptions(rows:Occurrence[],global:boolean,noteId?:string):LinkOption[]{
  const zone=Intl.DateTimeFormat().resolvedOptions().timeZone;
  const today=dateInZone(Date.now(),zone);
  const groups=new Map<string,LinkOption[]>(['本篇日程','今天','近期安排','已完成'].map(group=>[group,[]]));
  for(const o of rows){
    const group=fromNote(o,noteId)?'本篇日程':o.entry.done?'已完成':scheduleDate(o.entry,zone)===today?'今天':'近期安排';
    const time=whenLabel(o.slot,zone);
    const same=o.task&&o.path.endsWith(' / '+o.slot.title);
    groups.get(group)!.push({id:o.slot.key,group,icon:'calendar',title:!global&&same?time:time+' · '+o.slot.title,
      detail:global?same?o.path.slice(0,-o.slot.title.length-3):o.path:undefined,
      keywords:o.label+' '+o.path+' '+time.replace(/-/g,'/')+' '+time.replace(/^\d{4}-0?(\d+)-0?(\d+)/,'$1月$2日'),meta:o.entry.done?'已完成':undefined});
  }
  return [...groups.values()].flat();
}
export function OccurrenceSelect({rows,value,choose,global,noteId,disabled,label='具体日程',compact,scope,timeOnly}:{
  rows:Occurrence[];value?:ProgressSlot;choose:(row?:Occurrence)=>void;global?:boolean;
  noteId?:string;disabled?:boolean;label?:string;compact?:boolean;scope?:string;timeOnly?:boolean;
}){
  const choices=useMemo(()=>scheduleOptions(rows,!!global,noteId),[rows,global,noteId]);
  const stale=value&&!rows.some(o=>sameSlot(o.slot,value));
  const items:LinkOption[]=global?choices:[
    {id:'',title:rows.length?'整项任务':'整项任务（暂无日程）',icon:'check-square',meta:rows.length?rows.length+' 次日程可选':undefined},...choices];
  return <div className="qd-slot-select">{!compact&&<span>{global?scope?'具体日程 · '+scope:'具体日程':'记录范围'}</span>}
    <WorkLinkPicker label={label} icon="calendar" disabled={disabled||!rows.length&&!value}
      value={stale?'@stale':value?.key??''} items={items} selectedText={timeOnly&&value&&!stale?whenLabel(value):undefined}
      placeholder={stale?'日程已变化，请重新选择':rows.length?'选择具体日程':'暂无可选日程'}
      search={global?'搜索日期、日程、项目或任务':'搜索日期或日程名称'}
      onChange={id=>choose(rows.find(row=>row.slot.key===id))}/>
  </div>;
}

type Props={tasks:WorkTarget[];rows:Occurrence[];noteId?:string;owner?:WorkScope;
  value:WorkUpdate;change:(v:Partial<WorkUpdate>)=>void;prefix?:string;disabled?:boolean};
export function checkDestination(x:WorkUpdate,tasks:WorkTarget[],rows:Occurrence[]){
  const task=tasks.find(t=>t.key===x.task);
  if(x.task&&(!task||x.version!==task.version))return '任务已有变化，请重新选择。';
  if(x.schedule&&!rows.some(o=>sameSlot(o.slot,x.schedule!)&&o.task===x.task))return '日程或归属已有变化，请重新选择。';
  if(x.selected&&!x.task&&!x.schedule)return '请选择任务或具体日程。';
}

export function ProgressDestination({tasks,rows,noteId,owner,value:x,change,prefix='',disabled}:Props){
  const task=tasks.find(t=>t.key===x.task);
  const [browse,show]=useState(!!x.schedule&&!x.task);
  const global=browse||!!x.schedule&&!task;
  const items=useMemo<LinkOption[]>(()=>[
    {id:'@calendar',title:'从日程选择',icon:'calendar'},
    ...orderedTasks(tasks,rows,owner,noteId).map(({t,rank})=>({id:t.key,title:t.title,
      detail:[t.project,t.group].filter(Boolean).join(' / '),meta:t.done?'已完成':undefined,
      group:['本文关联','所属项目','其他任务'][rank]}))
  ],[tasks,rows,owner,noteId]);
  function choose(t?:WorkTarget,row?:Occurrence){
    change({task:t?.key??'',schedule:row?.slot,version:t?.version,selected:true,reason:'',state:undefined});
  }
  const issue=checkDestination(x,tasks,rows);
  const outside=task&&owner&&!inScope(task,owner);
  return <div className="qd-progress-destination">
    <div className="qd-slot-select"><span>记录到</span>
      <WorkLinkPicker label={prefix+'对应任务'} disabled={disabled} icon="check-square" items={items}
        placeholder="选择任务或日程" search="搜索项目、子项目或任务"
        value={global?'@calendar':issue&&x.task?'@stale':x.task} onChange={key=>{
          show(key==='@calendar');choose(tasks.find(t=>t.key===key));
        }}/>
    </div>
    {(global||task)&&<OccurrenceSelect label={prefix+'具体日程'} disabled={disabled} global={global} noteId={noteId}
      rows={global?rows:rows.filter(o=>o.task===task!.key)} value={x.schedule}
      choose={row=>choose(global?tasks.find(t=>t.key===row?.task):task,row)}/>}
    {(issue&&(x.task||x.schedule)||outside)&&<small role="status" className="qd-link-summary" data-warning="true">
      {issue||'这项任务属于其他项目，笔记归属保持不变。'}</small>}
  </div>;
}
