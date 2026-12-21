import {useMemo,useRef,useState} from 'react';
import {ProgressEditor} from '../../../src/components/projects/ProgressControls';
import type {WorkQuote,WorkScope} from '../../../src/data/workNote';
import type {ProgressEntry} from '../../../src/data/workStore';
import {inScope,pathFor,writingDirectory,type WorkDirectory,type WorkTarget} from '../../../src/data/projections/workWriting';
import {writingWeek} from '../../../src/data/projections/writingWeek';
import {useWorkdeck} from '../../../src/state/WorkdeckContext';
import type {KnowledgeNote} from '../../../src/data/knowledgeNotes';
import {I,Modal} from './common';
import {message} from './Projects';

export type ProgressDraft={text:string;quote?:WorkQuote;task?:WorkTarget};
type Props={
  initial:ProgressDraft;owner?:WorkScope;title?:string;notes:KnowledgeNote[];directory?:WorkDirectory;
  close:()=>void;save:(entry:ProgressEntry)=>Promise<void>;
};

/** One draft for home capture, a new paragraph or a selected passage. Search
 * changes visibility only. Only explicit choices become delivery targets. */
export function NoteProgress({initial,owner,title,close,save,notes,directory}:Props){
  const {projectSnapshots}=useWorkdeck();
  const {quote,task}=initial;
  const original=quote?.range??initial.text;
  const [text,write]=useState(original),[query,search]=useState('');
  const [targets,select]=useState<WorkTarget[]>(task?[task]:[]);
  const [expanded,expand]=useState(!!quote&&!task),[recent,filter]=useState(false);
  const [busy,setBusy]=useState(false),[error,warn]=useState(''),[discard,confirm]=useState(false);
  const lock=useRef(false);
  const needsTasks=expanded||targets.length>0;
  const dir=useMemo(()=>directory??(needsTasks?writingDirectory(projectSnapshots,[]):{tasks:[],projects:[]}),[directory,needsTasks,projectSnapshots]);
  const week=useMemo(()=>recent&&expanded?writingWeek(dir,projectSnapshots,notes):undefined,[recent,expanded,dir,projectSnapshots,notes]);
  const options=useMemo(()=>{
    if(!expanded)return [];
    const term=query.trim().toLocaleLowerCase();
    return dir.tasks.filter(t=>(!week||week.tasks.has(t.key))&&pathFor(t).toLocaleLowerCase().includes(term))
      .sort((a,b)=>Number(inScope(b,owner))-Number(inScope(a,owner))||Number(a.done)-Number(b.done));
  },[dir,owner,week,query,expanded]);
  const count=targets.length;
  const stale=targets.some(t=>!dir.tasks.some(row=>row.key===t.key&&row.version===t.version&&pathFor(row)===pathFor(t)));
  const label=count?(quote?'同步到 '+count+' 项任务':'写入笔记并同步 '+count+' 项'):quote?'请选择任务':'仅记在笔记';
  const blocked=stale||!!quote&&!count||text.trim().length>2000;
  function toggle(t:WorkTarget){
    select(old=>old.some(v=>v.key===t.key)?old.filter(v=>v.key!==t.key):[...old,t]);
    warn('');confirm(false);
  }
  function dismiss(){
    if(lock.current)return;
    if(text!==original&&text.trim())confirm(true);else close();
  }
  async function submit(){
    if(lock.current||blocked||!text.trim())return;
    lock.current=true;setBusy(true);warn('');confirm(false);
    try{await save({text,targets})}
    catch(e){warn(message(e))}
    finally{lock.current=false;setBusy(false)}
  }
  return <Modal title={quote?'将选段记为进展':'写进展'} onClose={dismiss}>
    <div className="noteProgress">
      {title&&<h3>{title}</h3>}
      <ProgressEditor label="进展内容" value={text} change={v=>{write(v);confirm(false);warn('')}}
        placeholder="这次完成了什么？" busy={busy} disabled={blocked} readOnly={!!quote} autoFocus={!quote}
        save={()=>void submit()} submit={busy?'正在保存…':label}
        actions={<button type="button" className="flat" disabled={busy} onClick={dismiss}>取消</button>}>
        {quote&&<p className="helper">原句已在正文，只同步进展。</p>}
        {text.trim().length>2000&&<p role="alert" className="warn">进展最多 2000 字，请分段记录。</p>}
        <fieldset disabled={busy}>
          <button type="button" className="hintAct" aria-expanded={expanded} onClick={()=>expand(!expanded)}>
            <I n="link" size={15}/>{count?'已选 '+count+' 项任务':'同步到项目任务'}<I size={14} n={expanded?'chevron-down':'chevron-right'}/>
          </button>
          {!!count&&<div className="chosenTasks">{targets.map(t=>
            <button type="button" key={t.key} aria-label={'移除 '+pathFor(t)} onClick={()=>toggle(t)}>
              <span>{pathFor(t)}</span><I n="close" size={14}/>
            </button>)}</div>}
          {expanded&&<div className="workFilter">
            <label className="find"><I n="search"/><input autoFocus={!!quote} type="search" aria-label="搜索项目或任务"
              placeholder="搜索项目、子项目或任务" value={query} onChange={e=>search(e.target.value)}
              onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing){e.preventDefault();e.stopPropagation()}}}/></label>
            <button type="button" aria-pressed={recent} onClick={()=>filter(!recent)}>上周有记录</button>
          </div>}
          {expanded&&week&&<small>{week.start} 至 {week.end}</small>}
          {expanded&&<div className="tree" role="group" aria-label="同步目标">
            {options.map(t=>{
              const picked=targets.some(x=>x.key===t.key);
              return <button type="button" key={t.key} aria-pressed={picked} aria-label={pathFor(t)} onClick={()=>toggle(t)}>
                <i className="square">{picked&&<I n="check" size={12}/>}</i>
                <span>{t.title}<small>{[t.project,t.group].filter(Boolean).join(' / ')}</small></span>
                <span className="grow"/><small>{t.status}</small>
              </button>;
            })}
            {!options.length&&<p className="helper">{dir.tasks.length?'没有匹配的任务，可更换关键词或筛选条件。':quote?'暂无可同步任务，原句会保留在笔记中。':'暂无可同步任务，可以先记在笔记里。'}</p>}
          </div>}
        </fieldset>
        {!!count&&<p className="helper">每项任务会收到这段进展，任务状态不变。</p>}
        {stale&&<p role="alert" className="warn">所选任务有变化，请移除后重新选择。</p>}
        {error&&<p role="alert" className="warn">{error}</p>}
        {discard&&<div role="alert" className="line">放弃本次修改？
          <button type="button" onClick={()=>confirm(false)}>继续写</button>
          <button type="button" onClick={close}>放弃修改</button>
        </div>}
      </ProgressEditor>
    </div>
  </Modal>;
}
