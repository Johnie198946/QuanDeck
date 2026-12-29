import {useImperativeHandle,useMemo,useRef,useState,type Ref} from 'react';
import {checkDispatchScope,dispatchProjects,noteDispatchScope} from '../../../src/data/projections/noteDispatchScope';
import {visibleSubprojects} from '../../../src/data/businessTasks';
import {TaskComposer,ExecutionPicker} from '../../../src/components/projects/TaskComposer';
import {ExistingTasks,useExistingTasks} from '../../../src/components/projects/TaskEntry';
import {useTaskAgents} from '../../../src/components/projects/useTaskAgents';
import {noteDispatchFileChoices} from '../../../src/data/noteDispatchPictures';
import {workQuoteSelection} from '../../../src/data/workPaper';
import type {WorkBlock,WorkQuote} from '../../../src/data/workNote';
import {dispatchSourceKey,taskAppointment,selectedTaskText} from '../../../src/data/noteTaskSource';
import {sendNoteDispatch} from '../../../src/data/sendNoteDispatch';
import {createPortal} from 'react-dom';
import {NoteTaskDialog,type NoteTaskSource} from '../../../src/components/knowledge/NoteTaskDialog';
import type {KnowledgeNote} from '../../../src/data/knowledgeNotes';
import {readKnowledge} from '../../../src/data/knowledgeStore';
import {materialNames,emptyPreparation,checkQuestionDraft,preparationChoices,preparationText,savePreparation,verifyPreparedSource,needsMask,maskExcerpts,
  type TaskPreparation} from '../../../src/data/notePreparation';
import {ExcerptPicker,PreparationFields} from './PreparationFields';
import {scopeKey,type NotePoint} from '../../../src/data/workNote';
import {useWorkdeck} from '../../../src/state/WorkdeckContext';
import {useSidebar} from '../studio/StudioInspector';
import {I,Modal} from './common';
import './prepare-task.css';

const message=(e:unknown)=>e instanceof Error?e.message:String(e);

type Next='save'|'send'|'arrange'|'parallel';
type Assignment={source:KnowledgeNote;request:string;prepared:true;initialAgent?:string};
function PrepareDialog({note,notes,point,close,saved}:{note:KnowledgeNote;notes:KnowledgeNote[];point?:NotePoint;close:()=>void;saved:(source:KnowledgeNote,next:Next,agentId?:string)=>void}){
  const [value,set]=useState<TaskPreparation>(()=>note.taskPreparation??(point?checkQuestionDraft(note,point):emptyPreparation()));
  const [merge,choose]=useState(point&&note.taskPreparation?point:undefined);
  const {snap,projectSnapshots,refreshProjects,toast}=useWorkdeck();
  const side=useSidebar()!;
  const owner=note.studio?.work?.owner;
  const projects=dispatchProjects(snap,projectSnapshots);
  const [hint]=useState(()=>noteDispatchScope(note,projects,notes));
  const id=hint.scope?.project??(!hint.choose&&projects.length===1?projects[0].project.id:undefined);
  const target=projects.find(s=>s.project.id===id);
  const sub=target&&visibleSubprojects(target).find(g=>g.id===hint.scope?.sub);
  const {defaultId,available,runtime}=useTaskAgents(target);
  const resolved=!hint.chooseSub&&(!hint.scope?.sub||sub);
  const direct=target&&defaultId&&resolved;
  const [agentId,chooseAgent]=useState('');
  const existing=useExistingTasks(resolved?target:undefined,value.goal,sub?.id,note);
  const pending=useRef(false);
  const savedDraft=useRef(note);
  const [preview,show]=useState(false);
  const [error,issue]=useState('');
  const [busy,wait]=useState(false);
  const [closing,confirm]=useState(false);
  const dirty=JSON.stringify(value)!==JSON.stringify(savedDraft.current.taskPreparation??emptyPreparation());
  const choices=useMemo(()=>preparationChoices(note),[note]);
  const keys=new Set(choices.map(row=>row.key));
  const invalid=new Set(value.excerpts.filter(row=>!keys.has(row.key)).map(row=>row.key));
  const count=preparationText(value).length;
  const flagged=value.excerpts.filter(needsMask);
  const masked=value.excerpts.filter(v=>v.masked).length;
  function restore(){
    const live=new Map(choices.map(row=>[row.key,row]));
    change({excerpts:value.excerpts.map(v=>{
      const original=v.masked&&live.get(v.key);
      return original?{...original,kind:v.kind}:v;
    })});
    show(false);
  }
  function change(edit:Partial<TaskPreparation>){
    set({...value,...edit});issue('');confirm(false);
  }
  async function openOriginal(taskId:string){
    if(!target||busy||pending.current)return;
    wait(true);issue('');
    try{
      if(dirty)await savePreparation(savedDraft.current,value,false);
      close();
      side.openReceipt({projectId:target.project.id,taskId,originNoteId:note.id});
    }catch(e){issue(message(e));wait(false)}
  }
  // This is an explicit send gesture. Opening or restoring a draft never dispatches it.
  async function dispatch(){
    if(!direct||!target||pending.current||busy||existing.length)return;
    if(agentId&&!available.has(agentId)){issue('所选连接已变化，请重新选择执行方式。');return}
    pending.current=true;wait(true);issue('');
    try{
      const savedNote=await savePreparation(savedDraft.current,value,true);
      savedDraft.current=savedNote;
      const projectId=target.project.id;
      const snapshots=await runtime.listProjects();
      const current=snapshots.find(s=>s.project.id===projectId&&!s.project.deletedAt);
      if(!current||current.project.name!==target.project.name||
        sub&&!current.projectPlanning?.subprojects?.some(g=>g.id===sub.id&&g.name===sub.name))
        throw Error('所属项目已变化，请打开派发设置。');
      const text=preparationText(value),instruction=value.goal.trim();
      const library=await readKnowledge();
      const live=library.notes.find(n=>n.id===savedNote.id&&!library.deletedNoteIds?.includes(n.id));
      verifyPreparedSource(live,savedNote.revision,text,scopeKey(owner),value.goal);
      if(live)checkDispatchScope(hint,noteDispatchScope(live,snapshots,library.notes));
      const noteSource={noteId:savedNote.id,lineIndex:0,prepared:true as const};
      const result=await sendNoteDispatch(runtime,{projectId,text,...agentId&&{mode:'single' as const},origin:{
        title:savedNote.title,noteSource,key:dispatchSourceKey(noteSource,text,'line'),instruction,preparedGoal:instruction,
        assignment:{requirement:instruction},dispatch:{agentId:agentId||defaultId,logic:[],customTags:[]},
        ...(sub&&{organization:{expectedRevision:current.projectPlanning?.revision??0,subprojectId:sub.id,name:sub.name}}),
      }});
      if(!result.ok||!result.taskId||result.dispatchMode==='conflict')throw Error(result.message||'请打开派发设置核对原任务。');
      if(result.dispatchMode==='joined'){
        await refreshProjects();
        issue(result.message||'原任务已存在，请打开原任务。');wait(false);return;
      }
      const linked=result.dispatchMode==='existing';
      close();
      side.dispatched({projectId,taskId:result.taskId,linked,message:result.message||'任务已记录，进展会回到这条笔记。'});
      void refreshProjects().catch(()=>toast('请重新打开项目管理查看最新进展。','error'));
    }catch(e){issue(message(e));wait(false)}
    finally{pending.current=false}
  }
  async function save(next:Next){
    if(busy||pending.current)return;
    if(next==='arrange'&&count>6000){issue('分项安排最多带入 6,000 字，请精简材料或改为单项派发。');return}
    wait(true);issue('');
    try{saved(await savePreparation(savedDraft.current,value,next!=='save'),next,agentId||undefined)}
    catch(e){issue(message(e));wait(false)}
  }
  function dismiss(){
    if(busy)return;
    if(preview){show(false);return}
    if(dirty){confirm(!closing);return}
    close();
  }
  const foot=<>
    {!closing&&!!flagged.length&&<p role="status" className="qprep-issue">
      {flagged.length} 份摘录可能含凭据，请核对后改写或脱敏。<button type="button" onClick={()=>{
        show(false);requestAnimationFrame(()=>document.querySelector<HTMLButtonElement>('.qprep-cut .qprep-mask')?.focus());
      }}>定位摘录</button>
      {flagged.length>1&&<button type="button" disabled={busy} onClick={()=>{
        change(maskExcerpts(value));show(true);
      }}>全部脱敏并预览</button>}</p>}
    {!closing&&!!masked&&!flagged.length&&<p role="status" className="qprep-issue qprep-masked">
      已脱敏 {masked} 份摘录，请核对预览。笔记原文不变。<button type="button" disabled={busy} onClick={restore}>还原摘录</button>
    </p>}
    {error&&<p className="qprep-issue" role="alert">{error}</p>}
    {closing?<><span>保留这次修改吗？</span><span className="grow"/>
      <button type="button" onClick={()=>confirm(false)}>继续编辑</button>
      <button type="button" onClick={close}>放弃修改</button></>:
      <small aria-live="polite">{value.excerpts.length} 段摘录 · {count.toLocaleString()} 字</small>}
    {!closing&&<span className="grow"/>}
    <button type="button" onClick={()=>void save('save')} disabled={busy}>保存草稿</button>
    {!closing&&!direct&&<button type="button" className="primary" onClick={()=>void save('send')}
      disabled={busy||!value.goal.trim()}>选择项目与设置</button>}
    {!closing&&direct&&!existing.length&&<button type="button" className="primary" onClick={()=>void dispatch()}
      disabled={busy||!value.goal.trim()}>{pending.current?'正在发送…':'发送任务'}<I n="plane" size={14}/></button>}
  </>;
  return <div className="qd-writing qprep"><Modal wide title="准备任务" onClose={dismiss} foot={merge?error?<p role="alert">{error}</p>:null:foot}>
    {merge?<div className="qprep-merge">
      <p>已有任务草稿。要加入这条待核实的问题吗？</p>
      <p>{merge.question}</p>
      <button type="button" onClick={()=>choose(undefined)}>保留原草稿</button>
      <button type="button" className="primary" onClick={()=>{
        try{change(checkQuestionDraft(note,merge,value));choose(undefined);show(false)}
        catch(e){issue(message(e))}
      }}>追加到草稿</button>
    </div>:point&&!preview&&!note.taskPreparation&&<p className="helper qprep-scope">
      {value.excerpts.length?'请核对问题和选中的正文摘录，确认前不会派发。':'请核对问题并选择要带入的原文。'}
    </p>}
    {!merge&&<><div className="qprep-title">
      <label htmlFor="qprep-goal">希望 Agent 交付什么？</label>
      <button type="button" onClick={()=>show(!preview)} aria-pressed={preview} disabled={busy}><I n={preview?'pencil':'document'} size={14}/>{preview?'继续编辑':'预览任务'}</button>
    </div>
    <TaskComposer tools={<>
      {direct&&target&&<button type="button" className="qprep-project" aria-label="派发设置" title="更换项目、排期或添加附件"
        onClick={()=>void save('send')} disabled={busy||!value.goal.trim()}><I n="folder" size={14}/>
        <span>{target.project.name}{sub?' / '+sub.name:''}</span><I n="chevron-down" size={12}/></button>}
      {direct&&!existing.length&&<ExecutionPicker available={available} agentId={agentId} canAdjust={available.size>1&&!!runtime.runParallelTask}
        busy={busy} allowPlan={!!value.goal.trim()} change={next=>next==='@adjust'?void save('parallel'):chooseAgent(next)}/>}
      {!note.studio?.work?.intake&&<button type="button" onClick={()=>void save('arrange')}
        title="拆成独立任务，分别安排执行者和日期" disabled={busy||!value.goal.trim()}><I n="plus" size={14}/>分项安排</button>}
    </>}>
      {preview?<pre className="qprep-preview">{preparationText(value)}</pre>:
        <textarea id="qprep-goal" disabled={busy} placeholder="例如，整理成一页行动计划，标出负责人、日期和待核实项" value={value.goal}
          autoFocus maxLength={1000} rows={2} onChange={e=>change({goal:e.target.value})}/>}
    </TaskComposer>
    {existing.length?<ExistingTasks rows={existing} hint="本篇已有这项任务。修改会保留在草稿里，补充材料请打开原任务。" busy={busy} open={id=>void openOriginal(id)}/>:
      <p className="helper qprep-scope">{note.studio?.work?.intake?'仅发送目标和选中的材料。':'发送一项任务，交付一份结果。需要分别跟进或排期时，选「分项安排」。'}</p>}
    <div hidden={preview}>
      <PreparationFields value={value} change={change} invalid={invalid} busy={busy} defaultKind={point?'data':'idea'} source={kind=><>
        <div className="qprep-title"><h3>从笔记取材</h3><small>点选加入「{materialNames[kind]}」</small></div>
        <ExcerptPicker kind={kind} choices={choices} value={value} change={change}/>
      </>}/>
    </div></>}
  </Modal></div>;
}

type Passage={blocks:WorkBlock[];quote:WorkQuote};
export type Prepare=(point?:NotePoint,passage?:Passage)=>void;
export function PrepareTask({notes,flush,disabled,arrange,prepare}:{notes:KnowledgeNote[];flush:()=>Promise<KnowledgeNote|undefined>;disabled?:boolean;arrange:(item:Assignment)=>void;prepare:Ref<Prepare>}){
  const side=useSidebar()!;
  const {toast}=useWorkdeck();
  const [note,edit]=useState<KnowledgeNote>();
  const [source,review]=useState<NoteTaskSource>();
  const [busy,wait]=useState(false);
  const [point,selectPoint]=useState<NotePoint>();
  useImperativeHandle(prepare,()=>(p,passage)=>void begin(p,passage));
  async function begin(seed?:NotePoint,passage?:Passage){
    if(disabled||busy||note||source)return;
    wait(true);
    try{
      const written=await flush();
      const latest=(await readKnowledge()).notes.find(n=>n.id===side.note.id&&!n.archivedAt);
      if(!written||!latest)throw Error('请先保存笔记。');
      if(latest.revision!==written.revision)throw Error('正文已修改，请重新打开核对。');
      if(seed&&scopeKey(latest.studio?.work?.owner)!==scopeKey(side.note.studio?.work?.owner))throw Error('所属项目已变化，请重新核对。');
      if(passage){
        const selection=workQuoteSelection(passage.blocks,passage.quote,latest.body);
        if(!selection)throw Error('选段已变化，请重新选择。');
        const lineIndex=latest.body.slice(0,selection.offset).split('\n').length-1;
        review({noteId:latest.id,noteTitle:latest.title,selection,lineIndex,selected:true,
          text:selectedTaskText(selection.quote),pictures:noteDispatchFileChoices(latest,selection),
          ...taskAppointment(latest,lineIndex,selection.quote)});
        return;
      }
      selectPoint(seed);edit(latest);
    }catch(e){toast(message(e),'error')}
    finally{wait(false)}
  }
  return <>
    {source?<NoteTaskDialog notes={notes} source={source} onClose={()=>review(undefined)} onOpenTask={target=>{review(undefined);edit(undefined);side.openReceipt({...target,originNoteId:side.note.id})}}
      onDispatched={receipt=>{review(undefined);edit(undefined);side.dispatched(receipt)}}/>:
      note&&createPortal(<PrepareDialog notes={notes} note={note} point={point} close={()=>edit(undefined)} saved={(next,send,agentId)=>{
        if(send==='save'){edit(undefined);toast('已保存任务草稿');return}
        const draft=next.taskPreparation!,owner=next.studio?.work?.owner;
        if(send==='arrange'){
          edit(undefined);arrange({source:next,request:preparationText(draft),prepared:true,initialAgent:agentId});return;
        }
        selectPoint(undefined);edit(next);
        review({noteId:next.id,noteTitle:next.title,lineIndex:0,prepared:true,text:preparationText(draft),
          preparation:{goal:draft.goal,agentId,parallel:send==='parallel',revision:next.revision,scope:scopeKey(owner),project:owner?.project,sub:owner?.sub}});
      }}/>,document.body)}
  </>;
}
