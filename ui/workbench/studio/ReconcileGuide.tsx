import {ShiftDetails} from './ShiftDetails';
import {useState} from 'react';
import {ModalDialog,DialogCloseButton} from '../../../src/components/ui/ModalDialog';
import {detachedTime} from '../../../src/data/guideRecovery';
import {reconnectGuide} from '../../../src/data/studioStore';
import type {KnowledgeNote} from '../../../src/data/knowledgeNotes';
import {message,useStudio} from './context';

export function ReconcileGuide({close,remember}:{close:()=>void;remember:(previous:KnowledgeNote)=>void}){
 const {note,go,selectDay,notify}=useStudio();
 const [base]=useState(note),[same,keep]=useState(false),[busy,setBusy]=useState(false),[issue,warn]=useState('');
 const [options,change]=useState({});
 const diff=detachedTime(base);
 if(!diff)return null;
 const review=diff.preview(same,options);
 async function apply(){
   if(!diff||busy||!base.projectTripPlan)return;
   setBusy(true);
   try{
     await reconnectGuide(base,same,options);
     remember(base);close();selectDay(diff.day);go('body');
     notify('时间已同步，之前的原文保留在成稿记录里。');
   }catch(e){warn(message(e));setBusy(false)}
 }
 return <ModalDialog className="qds-modal qds-finish" aria-label="同步正文与行程" onDismiss={close} busy={busy}>
   <header><strong>同步正文与行程</strong><DialogCloseButton label="取消" onClick={close}/></header>
   <div className="qds-dialog-scroll">
     <h3>{diff.item.title}</h3>
     <p>{diff.date||'第 '+(diff.day+1)+' 天'} · 行程中为 {diff.from}，你在正文里改成了 {diff.to}。</p>
     <div className="qds-reconcile-options" role="group" aria-label="时间与时长">
       <button type="button" aria-pressed={!same} onClick={()=>keep(false)}>按正文时间<strong>{diff.to} · {diff.minutes} 分钟</strong></button>
       {diff.originalMinutes!==diff.minutes&&<button type="button" aria-pressed={same} onClick={()=>keep(true)}>只改出发时间<strong>{diff.same} · {diff.originalMinutes} 分钟</strong></button>}
     </div>
     <div className="qds-impact" aria-live="polite">
       <strong>检查当天 {review.checked} 项安排</strong>
       <ShiftDetails review={review} options={options} change={change}/>
       {review.fixed&&<p>{review.fixed} 起不再顺延。</p>}
       {review.notes.map((s,i)=><p key={i}>{s}</p>)}
       {review.issues.map((s,i)=><p key={i} className="qds-risk">{s}</p>)}
     </div>
     <p>确认后恢复可编辑行程卡。你写过的原文会保留在成稿记录里。</p>
     {issue&&<p role="alert" className="qds-risk">{issue}</p>}
   </div>
   <footer><button type="button" className="qds-action" onClick={close}>暂不更改</button>
     <button type="button" className="qr-primary-action" disabled={busy||review.issues.length>0} onClick={()=>void apply()}>
       {review.shifts.length?'同步并调整 '+review.shifts.length+' 项':'同步时间并恢复卡片'}</button></footer>
 </ModalDialog>
}
