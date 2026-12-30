import {TaskEntry} from '../../../src/components/projects/TaskEntry';
import {useState} from 'react';
import {fromNote} from '../ProgressDestination';
import {EditScheduleTodo,NewScheduleTodo} from '../ScheduleTodoComposer';
import {whenLabel,slotLabel} from '../../../src/data/projections/progressTargets';
import type {AgendaEntry} from '../../../src/data/agendaSchedule';
import type {ProgressDraft} from './NoteProgress';
import {explicitTasks} from '../../../src/data/projections/noteConnections';
import {inScope} from '../../../src/data/projections/workWriting';
import {paperText} from '../../../src/data/workPaper';
import {readableDocument} from '../../../src/data/documentText';
import {editStudio} from '../../../src/data/studioStore';
import type {KnowledgeNote} from '../../../src/data/knowledgeNotes';
import {useWorkdeck} from '../../../src/state/WorkdeckContext';
import {NoteOptionsSlot} from '../NoteOptions';
import {useSidebar} from '../studio/StudioInspector';
import {SourceList} from './Paper';
import {Modal,I,type DialogType} from './common';
import type {Note,WorkLink} from './model';

type DialogProps={
 openTask:(project:string,task:string)=>void;
 receipt?:string;dialog?:DialogType;n:Note;close:()=>void;open:(m:DialogType)=>void;links:WorkLink[];go:(id:string)=>void;
 track?:()=>void;organize?:()=>void;roll:(redo:boolean)=>void;withdraw:(tasks:boolean)=>void;saved:KnowledgeNote;format:()=>void;
 retry:(id:string)=>void;cancelDelivery:(id:string)=>void;suggest:(s:Omit<ProgressDraft,'text'>)=>void;
};
export function WorkDialogs({dialog,organize,track,receipt,openTask,n,close,open,links,go,roll,withdraw,saved,format,retry,cancelDelivery,suggest}:DialogProps){
 const {toast}=useWorkdeck();
 const side=useSidebar();
 const [all,show]=useState(false);
 const [editing,edit]=useState<AgendaEntry>();
 const zone=Intl.DateTimeFormat().resolvedOptions().timeZone;
 if(!dialog)return null;
 if(dialog==='sources')return <Modal title="资料出处" onClose={close}>
   <SourceList ids={links}/>
   {!!links.length&&<p className="helper">资料由 Agent 提供。{links.some(l=>l.checkedAt)?`客户端另读取了 ${links.filter(l=>l.checkedAt).length} 个原页。`:'客户端尚未独立复核原页。'}点击来源可核对上下文。</p>}
 </Modal>;
 if(dialog==='toc')return <Modal title="文档目录" onClose={close}><div className="tree">
   <button onClick={()=>{close();go('title')}}><b>{n.paper.title||'无标题笔记'}</b></button>
   {n.paper.blocks.filter(b=>b.type==='h').map(b=><button key={b.id} style={{paddingLeft:(b.level||2)*12}} onClick={()=>{close();go(b.id)}}>
    <small>H{b.level}</small>{b.text||'未命名小节'}</button>)}
   {!n.paper.blocks.some(b=>b.type==='h')&&<p className="helper">将段落设为 H1 至 H6 标题，就能从这里跳转。</p>}
 </div></Modal>;
 if(dialog==='tasks'){
   const focus=receipt?n.info.deliveries?.[receipt]?.updates:undefined;
   const slots=n.occurrences.filter(o=>focus?focus.some(x=>x.schedule?.key===o.slot.key&&x.task===o.task&&x.schedule.projectId===o.slot.projectId):fromNote(o,n.id));
   const associated=n.tasks.filter(t=>t.assignmentNote===n.id||explicitTasks(saved,t.owner.project).has(t.task)||(t.history??t.progress).some(p=>p.noteId===n.id)||slots.some(o=>o.task===t.key));
   const locate=(id:string)=>{
     const entry=Object.entries(n.info.deliveries||{}).find(([,d])=>!d.cancelled&&d.updates.some(x=>id===x.key||id.endsWith(':'+x.key)));
     if(!entry)return;
     const quote=entry[1].quote;
     const anchor=quote?n.paper.blocks.find(b=>b.id===quote.id&&b.text===quote.before)?.id:
       n.paper.adopted[entry[0]]?.find(key=>n.paper.blocks.some(b=>b.id===key));
     if(anchor)return <button className="flat" onClick={()=>{close();go(anchor)}}>定位原文<I n="arrow-right" size={13}/></button>;
   };
   const options=focus?n.tasks.filter(t=>focus.some(x=>x.task===t.key)):[...associated,...n.tasks.filter(t=>!associated.includes(t)&&inScope(t,n.project))];
   const retries=Object.entries(n.info.deliveries||{}).filter(([,v])=>!v.done&&!v.cancelled);
   return <Modal title="项目任务" onClose={close} foot={<><button onClick={()=>open('project')}><I n="folder"/>选择项目</button><span className="grow"/><NewScheduleTodo zone={zone} sourceNoteId={n.id} initialProject={n.project?.project} initialSub={n.project?.sub}
      launcher={launch=><button disabled={n.locked} onClick={()=>launch()}><I n="calendar-plus"/>写日程</button>} onSaved={()=>{}}/>
      <button className="primary" onClick={()=>suggest({})}><I n="pencil" size={15}/>写进展</button></>}>
    {focus&&<div className="line receiptHead"><b>本次关联 · {focus.length} 处</b><span className="grow"/>
      <button className="flat" onClick={()=>open('tasks')}>查看全部关联<I n="arrow-right" size={13}/></button></div>}
    {!focus&&retries.map(([id,v])=><div className="stackBox" key={id}><b>同步未完成</b>
     {v.updates.map(x=><p key={x.key}>{x.text} · {x.schedule?slotLabel(x.schedule):n.tasks.find(t=>t.key===x.task)?.title||'任务不可用'}</p>)}
     <small>已写入的进展会保留，重试不会重复添加。</small>
     <div className="line"><button disabled={n.locked} onClick={()=>cancelDelivery(id)}>停止重试</button><button className="primary" disabled={n.locked} onClick={()=>retry(id)}>继续同步</button></div></div>)}
    {!!slots.length&&<section aria-label="本篇日程"><b>本篇日程 · {slots.length}</b>
      {slots.map(o=><div className="stackBox taskStack" key={o.slot.key}>
        <small>{o.path}</small><b>{o.task&&o.path.endsWith(' / '+o.slot.title)?whenLabel(o.slot):o.label}{o.entry.done?' · 已完成':''}</b>
        {!o.task&&o.entry.progress?.filter(p=>!p.source).map(p=><div className="logged" key={p.id}>
          <small>{p.progressOrigin?.noteId===n.id?'来自本文 · ':''}{new Date(p.at).toLocaleString('zh-CN')}</small>
          <p>{p.text}</p>{locate(p.id)}</div>)}
        <div className="line"><button className="hintAct" onClick={()=>suggest({task:n.tasks.find(t=>t.key===o.task),schedule:o.slot})}>记本次进展</button>
          {!o.entry.done&&<button className="flat" onClick={()=>edit(o.entry)}>编辑日程</button>}</div>
      </div>)}
      {editing&&<EditScheduleTodo entry={editing} close={()=>edit(undefined)}/>}
    </section>}
    {!!options.length&&<div className="seg" role="group" aria-label="进展范围">
      <button aria-pressed={!all} onClick={()=>show(false)}>来自本文</button><button aria-pressed={all} onClick={()=>show(true)}>任务全部进展</button>
    </div>}
    {focus?.some(x=>x.schedule?!slots.some(o=>o.slot.key===x.schedule!.key):!options.some(t=>t.key===x.task))&&
      <p className="helper">部分原关联已变化或不可用。已写入笔记的内容会保留。</p>}
    {!focus&&!slots.length&&!options.length&&!retries.length&&<p className="helper">选择项目可查看任务，也可以直接写日程或记录进展。</p>}
    {options.map(t=><section key={t.key} className="stackBox taskStack">
      <div className="line"><I n="folder"/><small>{t.project}</small></div>
      <TaskEntry row={t} onSelect={row=>openTask(row.owner.project,row.task)}/>
      {(t.history??t.progress).filter(p=>all||p.noteId===n.id).map(p=><div className="logged" key={p.id}>
        <small>{p.origin==='agent'?'Agent 回执 · ':p.noteId===n.id?'来自本文 · ':''}{new Date(p.at).toLocaleString('zh-CN')}</small>
        <p>{p.text}</p>{p.nextStep&&<p>下一步 · {p.nextStep}</p>}
        <span className="logScope">{p.occurrence?whenLabel(p.occurrence)+(p.occurrence.title!==t.title?' · '+p.occurrence.title:''):'整项任务'}</span>{locate(p.id)}</div>)}
      <div className="line"><button className="hintAct" onClick={()=>suggest({task:t})}><I n="pencil" size={14}/>补充进展</button>
       <NewScheduleTodo zone={zone} sourceNoteId={n.id} initialProject={t.owner.project} initialTask={t.task} initialSub={t.owner.sub} seed={t.title}
        launcher={launch=><button className="hintAct" onClick={()=>launch()}><I n="calendar-plus" size={14}/>安排日程</button>} onSaved={()=>{}}/>
      </div>
    </section>)}
   </Modal>
 }
 if(dialog==='history')return <Modal title="版本记录" onClose={close} foot={<><small>本次编辑最近 24 步</small><span className="grow"/><button disabled={!n.undo.length} onClick={()=>{close();roll(false)}}>撤销上一步</button></>}>
  <div className="tree">{!n.undo.length&&<p className="helper">还没有新的修改。历史版本会随笔记保留。</p>}
   {n.undo.map((m,i)=><details key={i} className="stackBox"><summary>{m.title}前 · {m.time}</summary>
     <b>{m.paper.title}</b><p className="samplePaper">{m.paper.blocks.map(b=>b.cells?b.cells.map(row=>row.join(' · ')).join('\n'):b.text).join('\n')}</p></details>)}
   <button onClick={format}><I n="history"/>查看正文与历史记录</button></div>
 </Modal>;
 if(dialog==='confirm'){
   const id=n.undo[0]?.delivery,receipt=id&&n.info.deliveries?.[id];
   const both=receipt&&receipt.done&&receipt.updates.length===1&&!receipt.updates[0].state;
   return <Modal title="撤销这次写入" onClose={close} foot={<><button onClick={close}>取消</button><span className="grow"/>
    <button onClick={()=>withdraw(false)}>只撤销正文</button>{both&&<button className="primary" onClick={()=>withdraw(true)}>一并撤回进展</button>}</>}>
     <p>{both?'这条进展已同步。只有它仍是目标任务或日程的最新记录时，才能一起撤回。':'这次同步涉及多条进展、状态更新或尚未完成。只撤销正文会保留已同步的记录。'}</p>
   </Modal>
 }
 if(dialog==='more')return <Modal title="笔记操作" onClose={close}>
  <div className="tree noteMore">
   {track&&<button onClick={track}><I n="check-square"/>查看分工</button>}
   {organize&&<button disabled={n.locked||side?.check.busy} onClick={organize}><I n="ask-ai"/>整理成</button>}
   <button onClick={()=>open('history')}><I n="history"/>版本记录</button>
   {!side?.editing&&!!(n.undo.length||n.redo.length)&&<div className="line">
     <button disabled={!n.undo.length||n.locked} onClick={()=>{close();roll(false)}}><I n="undo2"/>撤销</button>
     <button disabled={!n.redo.length||n.locked} onClick={()=>{close();roll(true)}}><I n="redo"/>重做</button>
   </div>}
   <button onClick={()=>open('attachment')}><I n="attachment"/>添加素材</button>
   <button onClick={format}><I n="pencil"/>正文排版与附件</button>
   <button onClick={async()=>{try{await navigator.clipboard.writeText(n.paper.title+'\n\n'+readableDocument(paperText(n.paper.blocks)));toast('已复制正文');close()}catch{toast('复制失败，请重新选择需要复制的内容。','error')}}}><I n="copy"/>复制正文</button>
   {saved.studio?.clips.map(c=><button key={c.id} onClick={()=>void editStudio(n.id,(_,s)=>{s.clips=s.clips.filter(v=>v.id!==c.id)}).catch(e=>toast(e.message,'error'))}><I n="close"/>移除素材 · {c.title}</button>)}
   {side?.editing&&<NoteOptionsSlot options={side.options} close={close}/>}
  </div>
 </Modal>;
 return null;
}
