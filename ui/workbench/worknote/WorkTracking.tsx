import {Modal} from './common';
import {TaskEntry} from '../../../src/components/projects/TaskEntry';
import type {WorkTarget} from '../../../src/data/projections/workWriting';
import {currentProduction,productionStep} from '../../../src/data/workProduction';
import type {KnowledgeNote} from '../../../src/data/knowledgeNotes';
import type {ChatDraft} from './Chat';

export function WorkTracking({note,rows,updates,disabled,locked,show,view,arrange,openTask,ask,record,organize}:{
  locked:boolean;show:boolean;view:(show:boolean)=>void;
  note:KnowledgeNote;rows:WorkTarget[];updates:ReadonlySet<string>;disabled:boolean;arrange:()=>void;organize:()=>void;
  openTask?:(project:string,task:string)=>void;ask:(d:ChatDraft)=>void;record:(task:WorkTarget)=>void;
}){
  const info=note.studio!.work!;
  const removed=updates.size-rows.filter(t=>updates.has(t.key)).length;
  const done=rows.filter(t=>t.done).length;
  const plan=currentProduction(info),step=productionStep(note);
  return <>
    {info.intake?.pending&&<button type="button" className="received" disabled={disabled} onClick={arrange}>核对未同步任务</button>}
    {show&&<Modal title="分工与日程" onClose={()=>view(false)} foot={<>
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
