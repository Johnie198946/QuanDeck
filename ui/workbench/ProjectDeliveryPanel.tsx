import {useId,useState} from 'react';
import {TaskDispositionButton} from '../../src/components/projects/TaskDispositionButton';
import {OutputDialog} from '../../src/components/outputs/OutputDialog';
import {Icon} from '../../src/components/ui/Icon';
import {DialogCloseButton,ModalDialog} from '../../src/components/ui/ModalDialog';
import type {Snapshot,TaskOutput} from '../../src/data/types';
import type {ProjectDeliverables,ProjectResult} from '../../src/data/projections/projectDeliverables';
import {readableNoteLines} from './libraryText';
import './project-delivery.css';

type Props={
  snapshot:Snapshot;results:ProjectDeliverables;open:(row:ProjectResult)=>void;
  materials:number;guide:()=>void;create:()=>void;complete:boolean;
};
type Target=ProjectDeliverables['targets'][number];
type Section='versions'|'pending'|'working';

function when(at:string,zone?:string){
  return at&&Number.isFinite(Date.parse(at))?new Date(at).toLocaleDateString('zh-CN',
    {month:'short',day:'numeric',timeZone:zone}):'';
}

function headline(row:ProjectResult){
  const excerpt=row.description?.trim().slice(0,2000);
  if(!excerpt||/^\s*<(?:!doctype|html|body|div|main|article|section)/iu.test(excerpt))return;
  return readableNoteLines(excerpt.replace(/^#{1,6}\s+.*$/gmu,'').replace(/\[S\d+\]/gu,''))
    .find(line=>line!==row.title&&!/^[|\[\]{}]/u.test(line));
}

export function resultCaption(row:ProjectResult){
  return [row.version,row.status].filter(Boolean).join(' · ');
}

function ResultEntry({row,show,zone}:{row:ProjectResult;show:()=>void;zone?:string}){
  return <li><button type="button" onClick={show}>
    <span><strong>{row.title}</strong>
      <small>{[row.taskTitle&&row.taskTitle!==row.title?row.taskTitle:'',row.fileNames?.join('、'),when(row.at,zone)].filter(Boolean).join(' · ')}</small>
    </span>
    <span data-pending={!!row.reviewable}>{resultCaption(row)}</span><Icon name="chevron-right" size={15}/>
  </button></li>;
}

function ChooseOutputTask({snapshot,targets,select,close,create}:{
  snapshot:Snapshot;targets:Target[];select:(id:string)=>void;close:()=>void;create:()=>void;
}){
  return <ModalDialog className="qpm-dialog qdl-picker" onDismiss={close} aria-label="选择交付任务">
    <header><div><h2>选择交付任务</h2><p>提交后单独验收。已结束的任务需先重新打开。</p></div>
      <DialogCloseButton label="关闭交付选择" onClick={close}/>
    </header>
    <div className="qpm-form-body">
      {targets.map(task=><div className="qdl-target" key={task.id}>
        {task.reopen?<><span>{task.title}</span>
          <TaskDispositionButton snapshot={snapshot} taskId={task.id} action="reopen" onSaved={()=>select(task.id)}/></>:
          <button type="button" onClick={()=>select(task.id)}><span>{task.title}</span>
            {task.draft&&<small>继续草稿</small>}<Icon name="chevron-right" size={15}/></button>}
      </div>)}
    </div>
    <footer><button type="button" onClick={create}>新建任务</button></footer>
  </ModalDialog>;
}

export function DeliveryStats({sections,id,current,show}:{
  sections:Record<Section,ProjectResult[]>;id:string;current?:Section;show:(section?:Section)=>void;
}){
  const button=(section:Section,label:string)=>{
    const rows=sections[section];
    return <button type="button" className="qdl-stat" aria-controls={id} aria-expanded={current===section}
      data-pending={section==='pending'&&!!rows.length} disabled={!rows.length}
      onClick={()=>show(section===current?undefined:section)}>
      {label}<b>{rows.length}</b>{!!rows.length&&<Icon name="chevron-down" size={13}/>}
    </button>;
  };
  return <div className="qdl-stats">
    {button('versions','交付版本')}{button('pending','待验收')}{!!sections.working.length&&button('working','其他稿件')}
  </div>;
}

export function ProjectDeliveryPanel({snapshot,results,open,materials,guide,create,complete}:Props){
  const {latest,pending,versions,drafts,working,targets}=results;
  const [tab,show]=useState<Section>();
  const [picking,choose]=useState(false);
  // Keep the exact draft and its revision for the lifetime of the editor.
  // A refresh can change task eligibility without discarding typed text.
  const [active,edit]=useState<{id:string;itemId?:string;draft?:TaskOutput}>();
  function select(id:string){
    edit({id,draft:targets.find(row=>row.id===id)?.draft});
  }
  const id=useId();
  const zone=snapshot.project.timeZone;
  const other=[...drafts,...working].filter(row=>row!==latest);
  const sections={versions,pending,working:other};
  const current=tab&&sections[tab].length?tab:undefined;
  function begin(){
    if(targets.length===1&&!targets[0].reopen)select(targets[0].id);
    else choose(true);
  }
  function read(row:ProjectResult){
    if(row.kind==='draft'){edit({id:row.taskId,itemId:row.itemId,draft:row.output});return;}
    open(row);
  }
  const preview=latest&&headline(latest);
  const ready=targets.some(task=>!task.reopen);
  if(!latest&&!materials&&!complete&&!ready)return null;
  return <section className="qdl-panel" data-empty={!latest||undefined} aria-label="项目成果">
    <div className="qdl-bar">
      <h2>{latest?'最新成果':'项目成果'}</h2>
      {latest&&<DeliveryStats sections={sections} id={id} current={current} show={show}/>}
      {!!targets.length&&<button type="button" className="qdl-submit" aria-haspopup="dialog" onClick={begin}>
        <Icon name="plus" size={14}/>提交成果
      </button>}
    </div>
    {latest?<div className="qdl-current">
      <button className="qdl-read" type="button" aria-label={(latest.kind==='guide'?'继续阅读：':'打开最新成果 · ')+latest.title} onClick={()=>read(latest)}>
        <span className="qdl-sheet" aria-hidden="true"><i/><i/><i/></span>
        <span className="qdl-copy">
          <span className="qdl-byline" data-pending={!!latest.reviewable} data-returned={latest.status==='已退回修改'||undefined}>
            {resultCaption(latest)}{latest.at&&<time dateTime={latest.at}>{when(latest.at,zone)}</time>}
          </span>
          <strong>{latest.title}</strong>
          {(latest.fileNames?.length||preview)?<span className="qdl-excerpt">{latest.fileNames?.join('、')||preview}</span>:null}
        </span>
        <span className="qdl-open">{latest.reviewable?'去验收':latest.kind==='draft'?'继续编辑':'打开'}<Icon name="arrow-right" size={15}/></span>
      </button>
      {!!pending.length&&!latest.reviewable&&<button type="button" className="qdl-alert" onClick={()=>read(pending[0])}>
        <span>待验收 · {pending[0].version}</span><strong>{pending[0].title}</strong><Icon name="arrow-right" size={15}/>
      </button>}
    </div>:<div className="qdl-start">
      {materials>0?<button type="button" onClick={guide}>{materials} 份资料可查看，去整理成果笔记 <Icon name="arrow-right" size={14}/></button>:
        complete?'任务已完成，尚未提交成果。':'还没有交付版本。可以提交文字、链接或文件。'}
    </div>}
    <ul id={id} hidden={!current} className="qdl-history" aria-label={current==='pending'?'待验收事项':current==='working'?'其他稿件':'交付版本'}>
      {current&&sections[current].map(row=><ResultEntry key={row.id} row={row} zone={zone} show={()=>read(row)}/>)}
    </ul>
    {picking&&<ChooseOutputTask snapshot={snapshot} targets={targets} close={()=>choose(false)}
      create={()=>{choose(false);create();}} select={task=>{choose(false);select(task);}}/>}
    {active&&<OutputDialog key={active.id} projectId={snapshot.project.id} taskId={active.id} itemId={active.itemId} output={active.draft} onClose={()=>edit(undefined)}/>}
  </section>;
}
