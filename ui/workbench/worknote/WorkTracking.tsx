import {I,Modal} from './common';
import {NoteMenu} from './NoteMenu';
import {NewScheduleTodo} from '../ScheduleTodoComposer';
import {TaskEntry} from '../../../src/components/projects/TaskEntry';
import {workPreparation,type WorkTarget} from '../../../src/data/projections/workWriting';
import {currentProduction,productionStep} from '../../../src/data/workProduction';
import type {KnowledgeNote} from '../../../src/data/knowledgeNotes';
import type {ChatDraft} from './Chat';

export function WorkDuringReply({rows,changed,track,locked,record}:{
  rows:WorkTarget[];changed:boolean;track:()=>void;locked:boolean;record:(task:WorkTarget)=>void;
}){
  const {open,dated,recorded,replies,running,missing}=workPreparation(rows);
  if(!open&&!changed)return null;
  const summary=[recorded&&recorded+' 项已记进展',replies&&replies+' 条建议待确认',running&&running+' 项执行中'].filter(Boolean).join(' · ');
  return <div className="workDuringReply">
    <button type="button" className="workParallel" aria-haspopup="dialog" onClick={track}>
      <I n="check-square" size={15}/><span>{changed?'分工或材料有更新 · 查看变化':open+' 项待跟进'+(dated?' · '+dated+' 项有排期':'')+' · 查看分工'}</span><I n="chevron-right" size={13}/>
    </button>
    {summary&&<span>{summary}</span>}
    {missing&&<button type="button" className="workMissing" disabled={locked} onClick={()=>record(missing)}
      aria-haspopup="dialog" title={missing.title} aria-label={'补进展 · '+missing.title}>
      <span>未记进展 · {missing.title}</span><b>补进展</b>
    </button>}
  </div>;
}

export function WorkTracking({prepare,follow,note,rows,updates,disabled,locked,show,view,arrange,openTask,ask,record,organize,open,log}:{
  prepare:()=>void;follow:()=>void;
  open:(dialog:'tasks'|'schedules')=>void;log:()=>void;
  locked:boolean;show:boolean;view:(show:boolean)=>void;
  note:KnowledgeNote;rows:WorkTarget[];updates:ReadonlySet<string>;disabled:boolean;arrange:()=>void;organize:()=>void;
  openTask?:(project:string,task:string)=>void;ask:(d:ChatDraft)=>void;record:(task:WorkTarget)=>void;
}){
  const info=note.studio!.work!,entry=info.intake;
  const removed=updates.size-rows.filter(t=>updates.has(t.key)).length;
  const done=rows.filter(t=>t.done).length;
  const plan=currentProduction(info),step=productionStep(note);
  const active=!!entry&&!entry.pending&&entry.project===info.owner?.project;
  return <>
    <NewScheduleTodo zone={Intl.DateTimeFormat().resolvedOptions().timeZone} sourceNoteId={note.id} initialProject={info.owner?.project}
      initialSub={info.owner?.sub} onSaved={()=>open('tasks')}
      launcher={launch=><NoteMenu name="任务与日程" className="workMenu"
        hint={active?'已完成 '+done+' 项，共 '+rows.length+' 项':'查看关联、安排工作与记录进展'}
        label={<><I n="calendar" size={15}/><span>任务<span>与日程</span></span>{active&&<small>{done}/{rows.length}</small>}</>}>
        {choose=><>
          <button type="button" disabled={locked} onClick={()=>choose(follow)}><I n="clock"/>{note.agentFollows?.length?'管理跟进':'持续跟进'}</button>
          <button type="button" disabled={locked} aria-label="交给 Agent" onClick={()=>choose(prepare)}><I n="plane"/>{note.taskPreparation?'继续任务草稿':'交给 Agent'}<small>一次</small></button>
          <hr/>
          {active?<button type="button" aria-label={'查看工作分工，已完成 '+done+' 项，共 '+rows.length+' 项'}
            onClick={()=>choose(()=>view(true))}><I n="check-square"/>查看分工<small>{done}/{rows.length}</small></button>:
           (!entry||entry.pending)&&<button type="button" disabled={disabled} onClick={()=>choose(arrange)}>
             <I n="check-square"/>{entry?'核对未同步任务':'安排工作'}</button>}
          <button type="button" onClick={()=>choose(()=>open('schedules'))}><I n="link"/>关联任务与日程</button>
          <button type="button" onClick={()=>choose(()=>open('tasks'))}><I n="history"/>项目任务与进展</button>
          <hr/>
          <button type="button" aria-label="快速写进展" onClick={()=>choose(log)}><I n="pencil"/>写进展</button>
          <button type="button" disabled={locked} onClick={()=>choose(launch)}><I n="calendar-plus"/>写日程</button>
        </>}
      </NoteMenu>}/>
    {active&&show&&<Modal title="分工与日程" onClose={()=>view(false)} foot={<>
      <small>已完成 {done} / {rows.length} 项</small><span className="grow"/>
      {!!rows.length&&!plan&&<button type="button" className="primary" disabled={disabled}
        onClick={()=>{view(false);organize()}}>准备材料</button>}
    </>}>
      {removed>0&&<p className="helper">发送后有 {removed} 项已移出本次分工。</p>}
      {!rows.length&&<p className="helper">当前项目中没有可查看的关联任务。</p>}
      {rows.map(t=><div key={t.key} className="qd-tracking-task">
        <TaskEntry row={t} updated={updates.has(t.key)} disabled={!openTask}
          onSelect={()=>{view(false);openTask?.(t.owner.project,t.task)}}>
            {t.changeReason&&<small>退回原因 · {t.changeReason.slice(0,160)}</small>}
            {t.progress.at(-1)?.text&&<small>最新进展 · {t.progress.at(-1)?.text.slice(0,160)}</small>}
            {t.reply&&<small>{t.reply.confirmed?'已确认回复':'待确认建议'} · {t.reply.text}</small>}
        </TaskEntry>
        <div className="qd-tracking-actions">
          {!t.done&&<button type="button" disabled={locked} onClick={()=>{view(false);record(t)}}>补充进展</button>}
          {plan&&(step==='prepare'||step==='edit')&&<button type="button" disabled={disabled} onClick={()=>{
            view(false);
            ask({action:'draft',guided:true,decision:{reuse:false},
              text:'只为「'+t.title+'」起草一个小节。依照已记录的进展，标明缺失的材料和待核实信息，只给本节文案。'});
          }}>起草本节</button>}
        </div>
      </div>)}
    </Modal>}
  </>;
}
