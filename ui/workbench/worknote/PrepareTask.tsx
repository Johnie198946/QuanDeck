import {useMemo,useRef,useState} from 'react';
import {TaskComposer,ExecutionPicker} from '../../../src/components/projects/TaskComposer';
import {ExistingTasks,useExistingTasks} from '../../../src/components/projects/TaskEntry';
import {useTaskAgents} from '../../../src/components/projects/OutlineReview';
import {dispatchSourceKey} from '../../../src/data/noteTaskSource';
import {sendNoteDispatch} from '../../../src/data/sendNoteDispatch';
import {createPortal} from 'react-dom';
import {NoteTaskDialog,type NoteTaskSource} from '../../../src/components/knowledge/NoteTaskDialog';
import type {KnowledgeNote} from '../../../src/data/knowledgeNotes';
import {readKnowledge} from '../../../src/data/knowledgeStore';
import {materialKinds,materialNames,emptyPreparation,preparationChoices,preparationSections,preparationText,savePreparation,verifyPreparedSource,needsMask,maskExcerpts,
  type MaterialKind,type TaskPreparation} from '../../../src/data/notePreparation';
import {clean} from '../../../src/data/chat/privacy';
import {scopeKey} from '../../../src/data/workNote';
import {useWorkdeck} from '../../../src/state/WorkdeckContext';
import {useSidebar} from '../studio/StudioInspector';
import {I,Modal} from './common';
import './prepare-task.css';

const hint={idea:'希望保留的判断、角度或想法',method:'希望怎么分析，采用什么步骤或口径',data:'数字、出处、链接或需要核实的事实'};
const message=(e:unknown)=>e instanceof Error?e.message:String(e);

type Next='save'|'send'|'arrange'|'parallel';
type Assignment={source:KnowledgeNote;request:string;prepared:true};
function PrepareDialog({note,close,saved}:{note:KnowledgeNote;close:()=>void;saved:(source:KnowledgeNote,next:Next,agentId?:string)=>void}){
  const [value,set]=useState<TaskPreparation>(()=>note.taskPreparation??emptyPreparation());
  const {snap,projectSnapshots,refreshProjects,toast}=useWorkdeck();
  const side=useSidebar()!;
  const owner=note.studio?.work?.owner;
  const rows=new Set(side.activity?.rows.map(row=>row.snapshot.project.id));
  const projects=[snap,...projectSnapshots.filter(s=>s.project.id!==snap.project.id)]
    .filter(s=>s.project.id&&!s.project.deletedAt);
  const id=owner?.project??(rows.size===1?[...rows][0]:!rows.size&&projects.length===1?projects[0].project.id:undefined);
  const target=projects.find(s=>s.project.id===id);
  const sub=target?.projectPlanning?.subprojects?.find(g=>g.id===owner?.sub);
  const {defaultId,available,runtime}=useTaskAgents(target);
  const direct=target&&defaultId&&(!owner?.sub||sub);
  const [agentId,chooseAgent]=useState('');
  const existing=useExistingTasks(!owner?.sub||sub?target:undefined,value.goal,sub?.id,note);
  const pending=useRef(false);
  const savedDraft=useRef(note);
  const [kind,select]=useState<MaterialKind>('idea');
  const [query,filter]=useState(''),[chapter,pickChapter]=useState('');
  const [preview,show]=useState(false);
  const [error,issue]=useState('');
  const [busy,wait]=useState(false);
  const [closing,confirm]=useState(false);
  const dirty=JSON.stringify(value)!==JSON.stringify(savedDraft.current.taskPreparation??emptyPreparation());
  const choices=useMemo(()=>preparationChoices(note),[note]);
  const current=new Map(choices.map((row,i)=>[row.key,i+1]));
  const selected=new Map(value.excerpts.map(v=>[v.key,v.kind]));
  const sections=useMemo(()=>preparationSections(choices),[choices]);
  const scope=sections.find(s=>s.key===chapter);
  const matching=(scope?.rows??choices).filter(row=>(row.source+' '+row.text).toLowerCase().includes(query.trim().toLowerCase()));
  const additions=matching.filter(v=>!selected.has(v.key));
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
      const current=(await runtime.listProjects()).find(s=>s.project.id===projectId&&!s.project.deletedAt);
      if(!current||current.project.name!==target.project.name||
        sub&&!current.projectPlanning?.subprojects?.some(g=>g.id===sub.id&&g.name===sub.name))
        throw Error('所属项目已变化，请打开派发设置。');
      const text=preparationText(value),instruction=value.goal.trim();
      const library=await readKnowledge();
      const live=library.notes.find(n=>n.id===savedNote.id&&!library.deletedNoteIds?.includes(n.id));
      verifyPreparedSource(live,savedNote.revision,text,scopeKey(owner),value.goal);
      const noteSource={noteId:savedNote.id,lineIndex:0,prepared:true as const};
      const result=await sendNoteDispatch(runtime,{projectId,text,...agentId&&{mode:'single' as const},origin:{
        title:savedNote.title,noteSource,key:dispatchSourceKey(noteSource,text,'line'),instruction,preparedGoal:instruction,
        assignment:{requirement:instruction},dispatch:{agentId:agentId||defaultId,logic:[],customTags:[]},
        ...(sub&&{organization:{expectedRevision:current.projectPlanning?.revision??0,name:sub.name}}),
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
  function remove(key:string){change({excerpts:value.excerpts.filter(v=>v.key!==key)})}
  function rewrite(item:TaskPreparation['excerpts'][number],text=item.text){
    select(item.kind);
    change({[item.kind]:[value[item.kind],text].filter(Boolean).join('\n\n'),excerpts:value.excerpts.filter(v=>v.key!==item.key)});
    requestAnimationFrame(()=>document.querySelector<HTMLTextAreaElement>('.qprep-columns textarea')?.focus());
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
  return <div className="qd-writing qprep"><Modal wide title="准备任务" onClose={dismiss} foot={foot}>
    <div className="qprep-title">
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
    {!preview&&<fieldset disabled={busy}>
      <div className="qprep-columns">
        <section aria-label="整理任务材料">
          <div className="seg" role="group" aria-label="材料分类" data-segment-control="">
            {materialKinds.map(k=>{
              const size=value.excerpts.filter(x=>x.kind===k).length+Number(!!value[k].trim());
              return <button type="button" key={k} aria-pressed={k===kind} onClick={()=>select(k)}>
                {materialNames[k]}{size?' · '+size:''}</button>;
            })}
          </div>
          <textarea rows={3} aria-label={materialNames[kind]} placeholder={hint[kind]} value={value[kind]} onChange={e=>change({[kind]:e.target.value})}/>
          <div className="qprep-stack">
            {!value.excerpts.length&&<p className="helper">可以只写目标。选中正文或素材，加入当前分类。</p>}
            {value.excerpts.map(v=><div key={v.key} className="qprep-cut">
              <div><button type="button" onClick={()=>select(v.kind)}>{materialNames[v.kind]}</button>
                <small>{current.has(v.key)?v.source+(v.masked?' · 已脱敏':''):'原文已变化，请重选'}</small>
                <button type="button" onClick={()=>rewrite(v)} aria-label={'转为可编辑材料 '+v.text.slice(0,30)} title="移入输入框，修改后作为手写材料使用"><I n="pencil" size={13}/>改写</button>
                <button type="button" className="icon" aria-label={'移除摘录 '+v.text.slice(0,30)} onClick={()=>remove(v.key)}><I n="close" size={14}/></button>
              </div>
              {flagged.includes(v)&&<button type="button" className="qprep-mask" onClick={()=>rewrite(v,clean(v.text))}
                title="隐去疑似凭据和本机路径后移入输入框，笔记原文不变">转为脱敏文本</button>}
              <p>{v.text}</p>
            </div>)}
          </div>
        </section>
        <section aria-label="从笔记取材">
          <div className="qprep-title"><h3>从笔记取材</h3><small>点选加入「{materialNames[kind]}」</small></div>
          <label className="find"><I n="search" size={15}/><input aria-label="搜索正文和素材" placeholder="搜索正文和素材" value={query} onChange={e=>filter(e.target.value)}/></label>
          {sections.length>0&&<div className="qprep-chapter">
            <select aria-label="按章节取材" value={chapter} onChange={e=>{pickChapter(e.target.value);filter('')}}>
              <option value="">全部章节和素材</option>
              {sections.map((s,i)=><option value={s.key} key={s.key}>{i+1}. {'　'.repeat(Math.min(s.level-1,2))}{s.title}</option>)}
            </select>
            {scope&&<button type="button" disabled={!additions.length} onClick={()=>change({
              excerpts:[...value.excerpts,...additions.map(row=>({...row,kind}))]
            })}>{!additions.length?'无新增':(query?'加入匹配段落':'加入本节')+' · '+additions.length}</button>}
          </div>}
          <div className="qprep-options" key={chapter+query}>
            {!matching.length&&<p className="helper">{query?'没有匹配的段落。':'还没有正文或素材，可以先手写材料。'}</p>}
            {matching.map(v=>{
              const marked=selected.get(v.key);
              return <button key={v.key} type="button" aria-pressed={!!marked}
                onClick={()=>marked?remove(v.key):change({excerpts:[...value.excerpts,{...v,kind}]})}>
                <small>{marked?materialNames[marked]:v.source==='正文'?'第 '+current.get(v.key)+' 段':v.source}<I n={marked?'check':'plus'} size={15}/></small>
                <span>{v.text}</span>
              </button>;
            })}
          </div>
        </section>
      </div>
    </fieldset>}
  </Modal></div>;
}

export function PrepareTask({flush,disabled,arrange}:{flush:()=>Promise<KnowledgeNote|undefined>;disabled?:boolean;arrange:(item:Assignment)=>void}){
  const side=useSidebar()!;
  const {toast}=useWorkdeck();
  const [note,edit]=useState<KnowledgeNote>();
  const [source,review]=useState<NoteTaskSource>();
  const [busy,wait]=useState(false);
  async function begin(){
    if(busy)return;
    wait(true);
    try{
      const written=await flush();
      const latest=(await readKnowledge()).notes.find(n=>n.id===side.note.id&&!n.archivedAt);
      if(!written||!latest)throw Error('请先保存笔记。');
      if(latest.revision!==written.revision)throw Error('正文已修改，请重新打开核对。');
      edit(latest);
    }catch(e){toast(message(e),'error')}
    finally{wait(false)}
  }
  return <>
    <button type="button" className="qds-text qnc-delegate" aria-label="交给 Agent" disabled={busy||disabled} aria-haspopup="dialog"
      title={side.note.taskPreparation?'继续准备已保存的任务草稿':'整理想法、方法和数据，确认后派发'} onClick={()=>void begin()}><I n="plane" size={15}/><span>交给 Agent</span></button>
    {source?<NoteTaskDialog source={source} onClose={()=>review(undefined)} onOpenTask={target=>{review(undefined);edit(undefined);side.openReceipt({...target,originNoteId:side.note.id})}}
      onDispatched={receipt=>{review(undefined);edit(undefined);side.dispatched(receipt)}}/>:
      note&&createPortal(<PrepareDialog note={note} close={()=>edit(undefined)} saved={(next,send,agentId)=>{
        if(send==='save'){edit(undefined);toast('已保存任务草稿');return}
        const draft=next.taskPreparation!,owner=next.studio?.work?.owner;
        if(send==='arrange'){
          edit(undefined);arrange({source:next,request:preparationText(draft),prepared:true});return;
        }
        const candidates=new Set(side.activity?.rows.map(row=>row.snapshot.project.id));
        edit(next);
        review({noteId:next.id,noteTitle:next.title,lineIndex:0,prepared:true,text:preparationText(draft),
          preparation:{goal:draft.goal,agentId,parallel:send==='parallel',revision:next.revision,scope:scopeKey(owner),project:owner?.project??(candidates.size===1?[...candidates][0]:undefined),sub:owner?.sub}});
      }}/>,document.body)}
  </>;
}
