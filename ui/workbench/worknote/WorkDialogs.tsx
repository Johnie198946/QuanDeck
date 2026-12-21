import {inScope,type WorkTarget} from '../../../src/data/projections/workWriting';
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
 openTask?:(project:string,task:string)=>void;
 dialog?:DialogType;n:Note;close:()=>void;open:(m:DialogType)=>void;links:WorkLink[];go:(id:string)=>void;
 roll:(redo:boolean)=>void;withdraw:(tasks:boolean)=>void;saved:KnowledgeNote;format:()=>void;
 retry:(id:string)=>void;cancelDelivery:(id:string)=>void;suggest:(task?:WorkTarget)=>void;
};
export function WorkDialogs({dialog,openTask,n,close,open,links,go,roll,withdraw,saved,format,retry,cancelDelivery,suggest}:DialogProps){
 const {toast}=useWorkdeck();
 const side=useSidebar();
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
   const associated=n.tasks.filter(t=>t.progress.some(p=>p.noteId===n.id));
   const options=[...associated,...n.tasks.filter(t=>!associated.includes(t)&&inScope(t,n.project))];
   const retries=Object.entries(n.info.deliveries||{}).filter(([,v])=>!v.done&&!v.cancelled);
   return <Modal title="项目任务" onClose={close} foot={<><button onClick={()=>open('project')}><I n="folder"/>选择项目</button><span className="grow"/><button className="primary" onClick={()=>suggest()}><I n="pencil" size={15}/>写进展</button></>}>
    {retries.map(([id,v])=><div className="stackBox" key={id}><b>同步未完成</b>
     {v.updates.map(x=><p key={x.key}>{x.text} · {n.tasks.find(t=>t.key===x.task)?.title||'任务不可用'}</p>)}
     <small>已写入的进展会保留，重试不会重复添加。</small>
     <div className="line"><button disabled={n.locked} onClick={()=>cancelDelivery(id)}>停止重试</button><button className="primary" disabled={n.locked} onClick={()=>retry(id)}>继续同步</button></div></div>)}
    {!options.length&&!retries.length&&<p className="helper">这里会显示所属项目的任务，以及从本文回填过的进展。</p>}
    {options.map(t=><section key={t.key} className="stackBox taskStack">
      <div className="line"><I n="folder"/><small>{[t.project,t.group].filter(Boolean).join(' / ')}</small><span className="grow"/><small>{t.status}</small></div>
      <b>{t.title}</b>
      {t.progress.filter(p=>p.noteId===n.id).map(p=><div className="logged" key={p.id}><small><I n="check" size={12}/> 来自本文 · {new Date(p.at).toLocaleString('zh-CN')}</small><p>{p.text}</p></div>)}
      <div className="line"><button className="hintAct" onClick={()=>suggest(t)}><I n="pencil" size={14}/>补充进展</button>
       {openTask&&<button className="hintAct" onClick={()=>openTask(t.owner.project,t.task)}>打开项目任务<I n="external" size={14}/></button>}</div>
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
     <p>{both?'任务里也记录了这条进展。只有它仍为该任务最新记录时，才能一起撤回。':'这次同步涉及多条进展、状态更新或尚未完成。只撤销正文会保留任务中的记录。'}</p>
   </Modal>
 }
 if(dialog==='more')return <Modal title="笔记操作" onClose={close}>
  <div className="tree">
   <button onClick={()=>open('project')}><I n="folder"/>项目与参考资料</button>
   <button onClick={()=>open('attachment')}><I n="attachment"/>添加素材</button>
   <button onClick={()=>open('tasks')}><I n="check-square"/>项目任务与进展</button>
   <button onClick={format}><I n="pencil"/>正文排版与附件</button>
   <button onClick={async()=>{try{await navigator.clipboard.writeText(n.paper.title+'\n\n'+readableDocument(paperText(n.paper.blocks)));toast('已复制正文');close()}catch{toast('复制失败，请重新选择需要复制的内容。','error')}}}><I n="copy"/>复制正文</button>
   {saved.studio?.clips.map(c=><button key={c.id} onClick={()=>void editStudio(n.id,(_,s)=>{s.clips=s.clips.filter(v=>v.id!==c.id)}).catch(e=>toast(e.message,'error'))}><I n="close"/>移除素材 · {c.title}</button>)}
   {side?.editing&&<NoteOptionsSlot options={side.options} close={close}/>}
  </div>
 </Modal>;
 return null;
}
