import {useState} from 'react';
import {I,Modal} from './common';
import {activityLabel,taskTimingLabel,arrangedTasks,type WorkTarget} from '../../../src/data/projections/workWriting';
import {currentProduction,productionStep} from '../../../src/data/workProduction';
import type {KnowledgeNote} from '../../../src/data/knowledgeNotes';
import type {ChatDraft} from './Chat';

export function WorkTracking({note,tasks,disabled,arrange,openTask,ask,record,organize}:{
  note:KnowledgeNote;tasks:WorkTarget[];disabled:boolean;arrange:()=>void;organize:()=>void;
  openTask?:(project:string,task:string)=>void;ask:(d:ChatDraft)=>void;record:(task:WorkTarget)=>void;
}){
  const [show,view]=useState(false);
  const info=note.studio!.work!,entry=info.intake;
  const rows=arrangedTasks(info,note.id,tasks);
  const done=rows.filter(t=>t.done).length;
  const plan=currentProduction(info),step=productionStep(note);
  if(!entry||entry.pending)return <button type="button" className="slim" aria-haspopup="dialog"
    disabled={disabled} onClick={arrange}><I n="check-square" size={15}/>{entry?'核对未同步任务':'安排工作'}</button>;
  if(entry.project!==info.owner?.project)return null;
  return <>
    <button type="button" className="slim" aria-label={'查看工作分工，已完成 '+done+' 项，共 '+rows.length+' 项'}
      aria-haspopup="dialog" onClick={()=>view(true)}><I n="check-square" size={15}/>任务 {done}/{rows.length}</button>
    {show&&<Modal title="分工与日程" onClose={()=>view(false)} foot={<>
      <small>已完成 {done} / {rows.length} 项</small><span className="grow"/>
      <button type="button" onClick={()=>view(false)}>关闭</button>
      {!!rows.length&&!plan&&<button type="button" className="primary" disabled={disabled}
        onClick={()=>{view(false);organize()}}>准备材料</button>}
    </>}>
      {!rows.length&&<p className="helper">当前项目中没有可查看的关联任务。</p>}
      {rows.map(t=><div key={t.key} className="qd-tracking-task">
        <button type="button" className="qd-tracking-row" disabled={!openTask}
          onClick={()=>{view(false);openTask?.(t.owner.project,t.task)}}>
          <I n={t.done?'check-square':'calendar'} size={16}/>
          <span><strong>{t.title}</strong><small>{[t.group,t.personal?'我跟进':'Agent',taskTimingLabel(t)].filter(Boolean).join(' · ')}</small>
            {t.progress.at(-1)?.text&&<small>最新进展 · {t.progress.at(-1)?.text.slice(0,160)}</small>}
            {t.reply&&<small>{t.reply.confirmed?'已确认回复':'待确认建议'} · {t.reply.text}</small>}
          </span><small>{activityLabel(t)}</small><I n="chevron-right" size={14}/>
        </button>
        <div className="qd-tracking-actions">
          {!t.done&&<button type="button" disabled={disabled} onClick={()=>{view(false);record(t)}}>补充进展</button>}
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
