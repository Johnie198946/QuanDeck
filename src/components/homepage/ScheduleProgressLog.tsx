import { localValues } from '../../integration/protectedStorage';
import {captureSpokenExperience} from '../../data/experienceEvidence';
import {classifyExperienceIntent} from '../../data/experienceIntent';
import {ExperienceSavedNotice} from '../../../ui/workbench/ExperienceSavedNotice';
import type {KnowledgeNote} from '../../data/knowledgeNotes';
import {ProgressEditor,ProgressEvent} from '../projects/ProgressControls';
import type { AgendaProgress } from '../../data/agentScheduleProgress';
import { useId, useRef, useState, type ReactNode } from 'react';
import { progressTimeIntent, type ProgressMove, type ScheduleProgress } from '../../data/scheduleProgress';
import { hasOutcomeDraft } from '../../data/scheduleOutcomeDraft';
import { Icon } from '../ui/Icon';

function localMinute(iso: string) {
  const date = new Date(iso);
  return new Date(+date - date.getTimezoneOffset()*60_000).toISOString().slice(0,16);
}
const stamp = new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const fullTime = new Intl.DateTimeFormat('zh-CN', { year:'numeric', month:'long', day:'numeric', weekday:'short', hour:'2-digit', minute:'2-digit', hourCycle:'h23' });
type Clarification = Extract<ReturnType<typeof progressTimeIntent>, {kind:'clarify'}>;

function TimeChoices({ intent, selected, choose }: { intent:Clarification; selected?:string; choose:(iso:string)=>void }) {
  return <fieldset className="qh-time-choices">
    <legend>{intent.reason}</legend>
    {intent.choices.map(option=><button type="button" key={option.dueAt} aria-pressed={selected===option.dueAt}
      onClick={()=>choose(option.dueAt)}>{option.label}</button>)}
  </fieldset>;
}

const receiptLabel = {checkpoint:'执行记录', submission:'交付记录', review:'验收记录', activity:'每日归纳',progress:'项目进展'};
const draftKey = (key: string) => 'quandeck.agenda-progress-draft.v1.' + key;
type Draft = {id: string; text: string; date: string; writtenAt?: number; override?: string};
export function progressDraft(key: string): Draft | undefined {
  try {
    const data = JSON.parse(localValues.getItem(draftKey(key)) ?? 'null');
    if (data && typeof data.id === 'string' && typeof data.text === 'string' && typeof data.date === 'string' && data.text) return data;
  } catch { /* The current editor remains available when storage cannot be read. */ }
}

export function clearProgressDraft(key: string, id: string) {
  if (progressDraft(key)?.id === id) localStorage.removeItem(draftKey(key));
}

export function ScheduleProgressLog({ startWriting=false,entryKey,sourceNote,resolveNote,openNote, experienceSource, date, records = [], submit, dueAt, deadline = dueAt, done, renderResult, completedAction, markComplete }: {
  startWriting?:boolean;
  sourceNote?:KnowledgeNote;
  resolveNote?:(id:string)=>KnowledgeNote|undefined;openNote?:(noteId:string,progressId:string)=>void;
  experienceSource: {title:string; projectId?:string; noteId?:string; taskId?:string};
  entryKey: string; date: string; records?: AgendaProgress[];
  dueAt: number; deadline?: number; done: boolean;
  completedAction?: ReactNode;
  markComplete?: ReactNode;
  renderResult?: (close: () => void, finish: () => void) => ReactNode;
  submit: (id: string, text: string, move?: ProgressMove) => Promise<void>;
}) {
  const review = document.documentElement.dataset.workbench === 'desktop';
  const formId = useId(), historyId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const completionDraft = !!renderResult && hasOutcomeDraft(entryKey);
  const [initial] = useState(() => progressDraft(entryKey));
  const requestId = useRef(initial?.id);
  const [editing, setEditing] = useState((startWriting||!!initial) && !(review && done)), [history, setHistory] = useState(false);
  const [text, setText] = useState(initial?.text ?? ''), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [receipt,setReceipt]=useState<{id:string;label:string}>();
  const [retry,setRetry]=useState<{id:string;text:string}>();
  async function remember(id:string,value:string){
    try {
      const index=records.findIndex(record=>record.id===id);
      const previous=(index<0?records:records.slice(0,index)).filter(record=>!record.source).at(-1)?.text;
      const result=await captureSpokenExperience({text:value,mode:'instruction',source:{...experienceSource,
        id:entryKey+':'+id,kind:'todo',quote:value},context:{title:experienceSource.title,previous}},experienceSource.taskId ?? entryKey);
      if(result.action==='unresolved')setError('进展已保存。请在经验目录选中要改的那条。');
      setRetry(undefined);
      if(result.receiptId) setReceipt({id:result.receiptId,label:result.action==='save' || !result.action?'已记住':'经验已更新'});
    } catch {setRetry({id,text:value});}
  }
  const currentInstruction=(value:string)=>classifyExperienceIntent(value,{title:experienceSource.title})
    .filter(part=>part.kind==='once').map(part=>part.text).join('。');
  const locked = useRef(false);
  const personal=records.filter(row=>!row.source);
  const activity=records.filter(row=>!!row.source);
  const latest=personal.at(-1),lastManual=latest;
  const [closing,setClosing] = useState(!review && !!initial && completionDraft);
  const [changedAt,setChangedAt] = useState(() => new Date(initial?.writtenAt ?? Date.now()));
  const [override,setOverride] = useState<string | undefined>(initial?.override);
  const [planning,setPlanning] = useState<{request:{id:string; dueAt:string; expectedAt:number}; previous:ScheduleProgress; kind:'move'|'correct'; clarification?: Clarification}>();
  const intent = done ? {kind:'none' as const} : progressTimeIntent(currentInstruction(text), changedAt, deadline);
  const proposed = intent.kind === 'move' ? intent.dueAt : undefined;
  const unclear = intent.kind === 'clarify';
  const needsChoice = unclear && !override;
  const moving = override === 'skip' || done ? undefined : override || proposed;
  function hideResult() {
    setClosing(false);
  }
  function finish() {
    hideResult(); setText(''); setOverride(undefined); setEditing(false); requestId.current = undefined;
  }

  function chooseTime(value?: string) {
    setOverride(value);
    const draft = progressDraft(entryKey);
    if (draft) try { localValues.setItem(draftKey(entryKey),JSON.stringify({...draft, override:value})); }
    catch { setError('改期选择未能暂存。'); }
  }
  function change(value: string) {
    requestId.current = crypto.randomUUID();
    setText(value); setError(''); setPlanning(undefined); setChangedAt(new Date()); setOverride(undefined);
    try {
      if (value) localValues.setItem(draftKey(entryKey), JSON.stringify({id:requestId.current,text:value,date,writtenAt:Date.now()}));
      else localStorage.removeItem(draftKey(entryKey));
    } catch { setError('本机未能暂存草稿，请先保存进展再离开。'); }
  }
  async function save(usePreview = false) {
    const preview = usePreview ? planning : undefined;
    const previous = preview?.previous;
    const correcting = preview?.kind === 'correct';
    const value = correcting && preview.request.dueAt
      ? '更正截止时间为 ' + fullTime.format(new Date(preview.request.dueAt))
      : previous?.text ?? text.trim();
    if (locked.current || !value || (usePreview ? !preview?.request.dueAt : needsChoice)) return;
    locked.current = true; setBusy(true); setError('');
    const id = preview?.request.id ?? (requestId.current ??= crypto.randomUUID());
    try {
      const target = preview?.request.dueAt ?? moving;
      await submit(id, value, target ? {dueAt:target,expectedAt:preview?.request.expectedAt ?? dueAt,...(correcting ? {correctsProgressId:previous!.id} : previous && {fromSaved:true})} : undefined);
      setPlanning(undefined);
      if (!previous) {
        void remember(id,value);
        if (progressDraft(entryKey)?.id === id) localStorage.removeItem(draftKey(entryKey));
        finish(); requestAnimationFrame(()=>trigger.current?.focus());
      }
    } catch (cause) { setError(cause instanceof Error ? cause.message : '进展未能保存，请重试'); }
    finally { locked.current = false; setBusy(false); }
  }
  function rescheduleAction(record: AgendaProgress) {
    if (record.source) return null;
    const value = record.text;
    if (record.scheduledFor) return <>
      <span className="qh-progress-applied">已改至 {stamp.format(new Date(record.scheduledFor))}</span>
      {!done && lastManual?.id === record.id && Date.parse(record.scheduledFor) === deadline &&
        <button type="button" className="qh-progress-link" disabled={busy} onClick={()=>{
          const original = progressTimeIntent(currentInstruction(value), new Date(record.at), deadline);
          const clarification = original.kind === 'clarify' ? original : undefined;
          const request = {id:crypto.randomUUID(),expectedAt:dueAt,dueAt:clarification ? '' : record.scheduledFor!};
          setError(''); setPlanning({kind:'correct',request,previous:record,clarification});
        }}>纠正时间</button>}
    </>;
    if (done) return null;
    if (record.keptTime || record.id !== lastManual?.id) return null;
    const intent = progressTimeIntent(currentInstruction(value), new Date(record.at), deadline);
    if (intent.kind === 'none') return null;
    const dueAtISO = intent.kind === 'move' ? intent.dueAt : '';
    if (dueAtISO && (Date.parse(dueAtISO) <= Date.now() || Date.parse(dueAtISO) === deadline)) return null;
    return <button type="button" className="qh-progress-link" disabled={busy} onClick={() => {
      setError('');
      setPlanning({kind:'move',request:{id:record.id,dueAt:dueAtISO,expectedAt:dueAt},previous:record,
        clarification:intent.kind === 'clarify' ? intent : undefined});
    }}><Icon name="calendar" size={12}/>应用改期</button>;
  }

  return <div className="qh-log">
    <div className="qh-log-actions">
      {review && done ? completedAction : <button type="button" className="qa-write" hidden={editing} ref={trigger} aria-controls={formId} aria-expanded={editing} onClick={() => { setPlanning(undefined); if(!editing)setHistory(true); setEditing(!editing); if (!review && !editing && completionDraft) setClosing(true); }}>
        <Icon name="pencil" size={12}/>{!review && completionDraft?'继续写结果':'写进展'}
      </button>}
      {receipt && <ExperienceSavedNotice key={receipt.id} receiptId={receipt.id} label={receipt.label} dismiss={()=>setReceipt(undefined)}/>}
      {retry && <button type="button" onClick={()=>void remember(retry.id,retry.text)}>进展已保存 · 重试记录经验</button>}
      <div className="qh-log-more">
        {markComplete}
      </div>
    </div>
    {editing && <><ProgressEditor id={formId} autoFocus={!initial} label="进展内容"
      placeholder="写下做到哪了，或下一步要做什么…" value={text} change={change} save={()=>void save(false)}
      busy={busy} disabled={needsChoice||closing}
      submit={closing?'':busy?'保存中…':needsChoice?'请选择时间':moving?'保存进展并改期':'保存进展'}
      actions={<>
        <button type="button" disabled={busy} onClick={()=>{setPlanning(undefined);setEditing(false);setClosing(false);
          requestAnimationFrame(()=>trigger.current?.focus());}}>收起</button>
        {!review && !done && renderResult && <label className="qh-mark-done"><input type="checkbox" checked={closing}
         onChange={e=>{ setPlanning(undefined); setClosing(e.target.checked); }}/>完成日程</label>}
        {!closing && !done && text.trim() && !proposed && !moving && !unclear &&
          <button type="button" onClick={() => chooseTime(new Date(Math.max(dueAt,Date.now()+3600_000)).toISOString())}>调整时间</button>}</>}>
      {!closing && (proposed || moving || unclear) && <div className="qh-reschedule-preview">
        {unclear ? <TimeChoices intent={intent} selected={moving} choose={chooseTime}/>
          : <label><input type="checkbox" checked={!!moving} onChange={e => chooseTime(e.target.checked ? proposed ?? new Date(deadline).toISOString() : 'skip')}/>更新本条日程</label>}
        {(moving || unclear) && <label>{unclear ? '自选时间' : '新截止'}
          <input type="datetime-local" aria-label="调整后的截止时间" value={moving ? localMinute(moving) : ''} onChange={e => {
            const at = new Date(e.target.value);
            if (Number.isFinite(+at)) chooseTime(at.toISOString());
          }}/>
        </label>}
        {moving && <time className="qh-chosen-time" dateTime={moving}>{fullTime.format(new Date(moving))}</time>}
        {unclear && <button type="button" aria-pressed={override === 'skip'} onClick={()=>chooseTime('skip')}>仅记进展</button>}
        {!moving && override === 'skip' && <span>保留原时间</span>}
      </div>}
    </ProgressEditor>{closing && renderResult?.(hideResult,finish)}</>}
    {planning && <form className="qh-follow-preview" aria-label={planning.kind === 'correct' ? '纠正已保存时间' : '确认改期'} onSubmit={event => { event.preventDefault(); void save(true); }}>
      {planning.clarification && <TimeChoices intent={planning.clarification} selected={planning.request.dueAt}
        choose={dueAt=>setPlanning({...planning,request:{...planning.request,dueAt}})}/>}
      <label>新的截止时间
        <input type="datetime-local" required value={planning.request.dueAt ? localMinute(planning.request.dueAt) : ''}
          min={localMinute(new Date(Date.now()+60000).toISOString())} onChange={event => {
            const at = new Date(event.target.value);
            setPlanning({...planning,request:{...planning.request,dueAt:Number.isFinite(+at) ? at.toISOString() : ''}});
          }}/>
      </label>
      {planning.request.dueAt && <time className="qh-chosen-time" dateTime={planning.request.dueAt}>
        {fullTime.format(new Date(planning.request.dueAt))}</time>}
      <div><button type="button" disabled={busy} onClick={() => setPlanning(undefined)}>取消</button>
        <button type="submit" disabled={busy || !planning.request.dueAt || (planning.kind === 'correct' && Date.parse(planning.request.dueAt) === deadline)}>{planning.kind === 'correct' ? '保存更正' : '确认改期'}</button></div>
    </form>}
    {error && <small role="alert">{error}</small>}
    {latest && <section className="q-work-progress-history">
      <div className="q-progress-tabs">
        <span>本次进展</span>
        <button type="button" aria-label={'全部 '+personal.length+' 条'} aria-controls={historyId} aria-expanded={history}
          onClick={()=>setHistory(!history)}>全部 {personal.length} 条 <Icon name="chevron-down" size={12}/></button>
      </div>
      <ol id={historyId} aria-label="进展记录">{(history?[...personal].reverse():[latest]).map(record =>
        <ProgressEvent key={record.id} at={record.at} text={record.text}
          note={record.progressOrigin?.noteId?resolveNote?.(record.progressOrigin.noteId):sourceNote}
          openNote={openNote&&record.progressOrigin?.kind==='note'&&record.progressOrigin.noteId?id=>openNote(id,record.id):undefined}
          label={record.progressOrigin?.kind==='note'?'帮你记':record.progressOrigin?.kind==='project'?'项目管理':'我'} origin={record.source||'home'}
          icon={record.source==='progress'?'folder':record.source?'ask-ai':'pencil'}>
          {record.nextStep&&<small className="q-progress-follow">下一步 · {record.nextStep}</small>}
          {rescheduleAction(record)}
        </ProgressEvent>
      )}</ol>
    </section>}
    {!!activity.length&&<details className="q-work-progress-history qh-task-activity">
      <summary>任务动态 · {activity.length} 条</summary>
      <ol aria-label="任务动态">{[...activity].reverse().map(record=>
        <ProgressEvent key={record.id} at={record.at} text={record.text} label={receiptLabel[record.source!]}
          origin={record.source!} icon={record.source==='progress'?'folder':'ask-ai'} note={sourceNote}/>)}</ol>
    </details>}
  </div>;
}
