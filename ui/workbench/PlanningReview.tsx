import {useEffect,useRef,useState} from 'react';
import {ModalDialog,DialogCloseButton} from '../../src/components/ui/ModalDialog';
import {planningImpact,type ScheduleImpact} from '../../src/data/planningImpact';
import type {Snapshot} from '../../src/data/types';
import type {PlannedTask} from '../../src/data/projectPlanning';
import './planning-review.css';

// undefined saves the active task only. No optimistic write before the choice.
type Decision=string|false|undefined;
type Request={title:string;impact:ScheduleImpact};
export function usePlanningReview(){
  const [pending,show]=useState<Request>();
  const resolver=useRef<((decision:Decision)=>void)|undefined>(undefined);
  useEffect(()=>()=>{resolver.current?.(false);resolver.current=undefined},[]);
  function choose(choice:Decision){
    const resolve=resolver.current;
    resolver.current=undefined;show(undefined);resolve?.(choice);
  }
  function review(s:Snapshot,title:string,id:string,item:string|undefined,fields:PlannedTask,after?:string|null):Promise<Decision>{
    const impact=planningImpact(s,id,item,fields,after);
    if(!impact.moves.length&&!impact.warnings.length)return Promise.resolve(undefined);
    if(resolver.current)return Promise.resolve(false);
    return new Promise(resolve=>{resolver.current=resolve;show({title,impact})});
  }
  const impact=pending?.impact;
  const dialog=pending&&impact&&<ModalDialog className="qd-change-review" aria-label="检查排期影响" onDismiss={()=>choose(false)}>
    <header><h2>检查排期影响</h2><DialogCloseButton label="取消排期" onClick={()=>choose(false)}/></header>
    <div className="qd-change-body">
      <p>修改「{pending.title}」{impact.moves.length?'会影响 '+impact.moves.length+' 项后续工作。顺延时会保留任务时长。':'前，请核对以下安排。'}</p>
      {impact.moves.map(m=><div className="qd-change-row" key={m.key}>
        <strong>{m.title}</strong><span>{m.before.start} 至 {m.before.end}</span><b>→ {m.start} 至 {m.end}</b>
      </div>)}
      {impact.moves.some(m=>m.calendar)&&<p>相关日历提醒会跟着结束日期调整。</p>}
      {impact.warnings.map((v,i)=><p key={i} className="qd-change-note">{v}</p>)}
    </div>
    <footer><button type="button" onClick={()=>choose(false)}>取消</button>
      <button type="button" data-primary={!impact.moves.length||undefined} onClick={()=>choose(undefined)}>仅保存当前任务</button>
      {!!impact.moves.length&&<button type="button" data-primary onClick={()=>choose(impact.stamp)}>一并顺延 {impact.moves.length} 项</button>}
    </footer>
  </ModalDialog>;
  return {review,dialog};
}
