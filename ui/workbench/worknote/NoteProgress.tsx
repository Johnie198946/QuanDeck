import {useId,useMemo,useRef,useState} from 'react';
import {ProgressEditor} from '../../../src/components/projects/ProgressControls';
import type {WorkQuote,WorkScope} from '../../../src/data/workNote';
import type {ProgressEntry,AppointmentTarget} from '../../../src/data/workStore';
import {inScope,pathFor,writingDirectory,type WorkDirectory,type WorkTarget} from '../../../src/data/projections/workWriting';
import {progressOccurrences,sameSlot,whenLabel,type Occurrence,type ProgressSlot} from '../../../src/data/projections/progressTargets';
import {writingWeek} from '../../../src/data/projections/writingWeek';
import {useWorkdeck} from '../../../src/state/WorkdeckContext';
import type {KnowledgeNote} from '../../../src/data/knowledgeNotes';
import {OccurrenceSelect,orderedTasks,scheduleOptions} from '../ProgressDestination';
import {WorkLinkPicker} from '../WorkLinkPicker';
import {I,Modal} from './common';
import {message} from './Projects';

export type ProgressDraft={text:string;quote?:WorkQuote;task?:WorkTarget;schedule?:ProgressSlot};
type Props={
  initial:ProgressDraft;owner?:WorkScope;title?:string;notes:KnowledgeNote[];directory?:WorkDirectory;
  noteId?:string;rows?:Occurrence[];close:()=>void;save:(entry:ProgressEntry)=>Promise<void>;
};
type Choice={task:WorkTarget;slot?:undefined}|AppointmentTarget;
const key=(v:Choice)=>v.slot?v.slot.key:v.task.key;

/** The same editor for capture, a new paragraph or an existing passage.
 * Selection survives filtering. A schedule substitutes for a task destination,
 * so choosing a date never also sends a second record to its parent. */
export function NoteProgress({initial,owner,title,close,save,notes,directory,rows,noteId}:Props){
  const {projectSnapshots}=useWorkdeck();
  const formId=useId();
  const [adding,add]=useState(false);
  const {quote,task,schedule}=initial;
  const original=quote?.range??initial.text;
  const [text,write]=useState(original),[query,search]=useState('');
  const [targets,select]=useState<Choice[]>(()=>schedule?[{task,slot:schedule}]:task?[{task}]:[]);
  const [expanded,expand]=useState(!!quote&&!task),[recent,filter]=useState(false),[alsoBody,include]=useState(true);
  const [busy,setBusy]=useState(false),[error,warn]=useState(''),[discard,confirm]=useState(false);
  const lock=useRef(false);
  const dir=useMemo(()=>directory??writingDirectory(projectSnapshots,[]),[directory,projectSnapshots]);
  const calendar=useMemo(()=>rows??progressOccurrences(projectSnapshots,notes),[rows,projectSnapshots,notes]);
  const byKey=useMemo(()=>new Map(calendar.map(o=>[o.slot.key,o])),[calendar]);
  const tasks=useMemo(()=>new Map(dir.tasks.map(t=>[t.key,t])),[dir.tasks]);
  const week=useMemo(()=>recent&&expanded?writingWeek(dir,projectSnapshots,notes):undefined,[recent,expanded,dir,projectSnapshots,notes]);
  const options=useMemo(()=>{
    if(!expanded)return [];
    const terms=query.trim().toLocaleLowerCase().split(/\s+/);
    return orderedTasks(dir.tasks,calendar,owner,noteId).filter(({t})=>
      (!week||week.tasks.has(t.key))&&terms.every(q=>pathFor(t).toLocaleLowerCase().includes(q)));
  },[dir,owner,week,query,expanded,calendar,noteId]);
  const appointments=targets.filter((v):v is AppointmentTarget=>!!v.slot);
  const count=targets.length;
  const stale=targets.some(({task:t,slot})=>{
    const live=t&&tasks.get(t.key),row=slot&&byKey.get(slot.key);
    return !!t&&(!live||live.version!==t.version||pathFor(live)!==pathFor(t))||
      !!slot&&(!row||!sameSlot(slot,row.slot)||row.task!==(t?.key??''));
  });
  const toBody=!quote&&(!noteId||!count||alsoBody);
  const label=!count?quote?'请选择关联':'仅记在笔记':!toBody?
    !appointments.length?'同步到 '+count+' 项任务':count===1?'记录到本次日程':'同步到 '+count+' 处':
    count===1&&appointments.length?'写入并同步日程':'写入笔记并同步 '+count+' 项';
  const blocked=stale||!!quote&&!count||text.trim().length>2000;
  const selectedKeys=useMemo(()=>new Set(targets.map(key)),[targets]);
  const available=useMemo(()=>scheduleOptions(calendar.filter(o=>!selectedKeys.has(o.slot.key)),true,noteId),
    [calendar,selectedKeys,noteId]);
  function replace(next:Choice[]){
    select(next);warn('');confirm(false);
  }
  function toggle(t:WorkTarget){
    replace(targets.some(v=>v.task?.key===t.key)?targets.filter(v=>v.task?.key!==t.key):[...targets,{task:t}]);
  }
  function chooseSchedule(id:string){
    const o=byKey.get(id);
    if(!o||selectedKeys.has(id))return;
    const task=tasks.get(o.task);
    replace([...targets.filter(v=>!task||v.task?.key!==task.key||v.slot),{slot:o.slot,task}]);
    expand(false);add(false);
  }
  function dismiss(){
    if(lock.current)return;
    if(text!==original&&text.trim())confirm(true);else close();
  }
  async function submit(){
    if(lock.current||blocked||!text.trim())return;
    lock.current=true;setBusy(true);warn('');confirm(false);
    try{await save({text,targets:targets.flatMap(v=>v.slot?[]:[v.task]),appointments,alsoBody:toBody})}
    catch(e){warn(message(e))}
    finally{lock.current=false;setBusy(false)}
  }
  return <Modal title={quote?'将选段记为进展':'写进展'} onClose={dismiss} foot={discard?
    <><small role="alert">放弃本次修改？</small><span className="grow"/>
      <button type="button" onClick={()=>confirm(false)}>继续写</button>
      <button type="button" onClick={close}>放弃修改</button></>:
    <><button type="button" className="flat" disabled={busy} onClick={dismiss}>取消</button>
      <button type="submit" form={formId} disabled={busy||blocked||!text.trim()} className="primary"
        title={label+'（⌘ / Ctrl + Enter）'}>{busy?'正在保存…':label}</button></>}>
    <div className="noteProgress">
      {title&&<h3><I n="document" size={15}/>{title}</h3>}
      <ProgressEditor label="进展内容" value={text} change={v=>{write(v);confirm(false);warn('')}}
        placeholder="这次完成了什么？" busy={busy} disabled={blocked} readOnly={!!quote} autoFocus={!quote}
        save={()=>void submit()} id={formId} submit="">
        {quote&&<p className="helper">原句已在正文，只同步进展。</p>}
        {text.trim().length>2000&&<p role="alert" className="warn">进展最多 2000 字，请分段记录。</p>}
        <fieldset disabled={busy}>
          <div className="destinationHead"><b>关联到</b>
            <small role="status">{count?'已选 '+count+' 处':quote?'请选择任务或日程':'未选择时仅记在笔记'}</small>
            {!!count&&<button type="button" className="addLink" aria-expanded={adding||expanded} onClick={()=>{
              if(adding||expanded){add(false);expand(false)}else add(true);
            }}><I n={adding||expanded?'check':'plus'} size={14}/>{adding||expanded?'完成选择':'继续关联'}</button>}
          </div>
          {!!count&&<div className="chosenTasks">{targets.map((v,i)=>{
            const {task:t,slot}=v;
            const row=slot&&byKey.get(slot.key);
            const name=t?pathFor(t):slot?.title;
            const siblings=t&&targets.some(x=>x!==v&&x.task?.key===t.key);
            const slots=t?calendar.filter(o=>o.task===t.key&&(!selectedKeys.has(o.slot.key)||o.slot.key===slot?.key)):[];
            return <section key={key(v)} aria-label={'关联到 '+name}>
              <div><I n={t?'check-square':'calendar'} size={16}/>
                <span><strong>{t?.title||slot?.title}</strong>
                  <small>{t?[t.project,t.group].filter(Boolean).join(' / '):row?.path||'原日程已变化'}
                    {owner&&t&&!inScope(t,owner)&&' · 其他项目'}</small></span>
                <button className="removeLink" type="button" aria-label={'移除 '+name}
                  onClick={()=>replace(targets.filter(x=>x!==v))}><I n="close" size={15}/></button>
              </div>
              {t&&!siblings&&(!!slots.length||!!slot)?<OccurrenceSelect rows={slots} compact noteId={noteId} disabled={busy}
                label={count>1?'第'+(i+1)+'个目标的具体日程':'具体日程'} value={slot}
                choose={o=>replace(targets.map(x=>x!==v?x:o?{task:t,slot:o.slot}:{task:t}))}/>:
                <small className="fixedScope">{slot?whenLabel(slot)+(t&&slot.title!==t.title?' · '+slot.title:''):'整项任务'}</small>}
            </section>;
          })}</div>}
          {(!count||adding&&!expanded)&&<div className="destinationTools">
            <button type="button" aria-label="同步到项目任务" aria-expanded={expanded} onClick={()=>{expand(!expanded);search('')}}>
              <I n="check-square" size={16}/>{expanded?'收起任务':count?'再选任务':'选择任务'}<I size={15} n="chevron-down"/>
            </button>
            <WorkLinkPicker label="从日程选择" value="" icon="calendar" disabled={busy||!available.length}
              items={available} onChange={chooseSchedule} search="搜索日期、日程、项目或任务"
              placeholder={!available.length?count?'暂无其他日程':'暂无日程':count?'再选日程':'选择日程'}/>
          </div>}
          {expanded&&<div className="workFilter">
            <label className="find"><I n="search"/><input autoFocus type="search" aria-label="搜索项目或任务"
              placeholder="搜索项目、子项目或任务" value={query} onChange={e=>search(e.target.value)}
              onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing){e.preventDefault();e.stopPropagation()}}}/></label>
            <button type="button" aria-pressed={recent} onClick={()=>filter(!recent)}>上周有记录</button>
          </div>}
          {expanded&&week&&<small>{week.start} 至 {week.end}</small>}
          {expanded&&<div className="tree" role="group" aria-label="同步目标">
            {options.map(({t,rank},i)=>{
              const picked=targets.some(x=>x.task?.key===t.key);
              return <div key={t.key}>
                {rank!==options[i-1]?.rank&&<small className="rankLabel">{['本文关联','所属项目',owner?'其他任务':'全部任务'][rank]}</small>}
                <button type="button" aria-pressed={picked} aria-label={pathFor(t)} onClick={()=>toggle(t)}>
                  <i className="square">{picked&&<I n="check" size={12}/>}</i>
                  <span>{t.title}<small>{[t.project,t.group].filter(Boolean).join(' / ')}</small></span>
                  <span className="grow"/><small>{t.status}</small>
                </button>
              </div>;
            })}
            {!options.length&&<p className="helper">{dir.tasks.length?'没有匹配的任务，可更换关键词或筛选条件。':'暂无可同步任务，可选择具体日程。'}</p>}
          </div>}
        </fieldset>
        {noteId&&!quote&&!!count&&<label className="choiceLine"><input type="checkbox" disabled={busy} checked={alsoBody}
          onChange={e=>include(e.target.checked)}/>同时写入笔记正文</label>}
        {stale&&<p role="alert" className="warn">任务或日程有变化，请移除后重新选择。</p>}
        {error&&<p role="alert" className="warn">{error}</p>}
      </ProgressEditor>
    </div>
  </Modal>;
}
