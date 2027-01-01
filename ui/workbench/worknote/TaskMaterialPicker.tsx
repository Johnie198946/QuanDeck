import { readProjectById } from '../../../src/data/projectUpdates';
import {LoadingState} from '../../../src/components/ui/LoadingState';
import {useEffect,useLayoutEffect,useMemo,useRef,useState,type RefObject} from 'react';
import {createPortal} from 'react-dom';
import {useWorkdeck} from '../../../src/state/WorkdeckContext';
import {taskCard} from '../../../src/data/projections/taskBriefData';
import {parallelScope} from '../../../src/data/parallelTask';
import {useKnowledgeLibrary} from '../../../src/components/knowledge/useKnowledgeLibrary';
import {ModalDialog,DialogCloseButton} from '../../../src/components/ui/ModalDialog';
import {checkPendingFiles} from '../../../src/data/taskAttachments';
import {fileSize} from '../../../src/data/outputFiles';
import {selectNoteFile,changedExcerpts} from '../../../src/data/taskExcerpts';
import {saveTaskMaterials,taskMaterialDraft,draftFiles,editMaterialDraft,linkedOriginals,needsMaterialReview,hasDraftSource,hasSelection,toggleProjectSource,checkedDraft,type TaskMaterialDraft} from '../../../src/data/taskMaterialDraft';
import {maskExcerpts,materialKinds,materialNames,materialQuestion,hasTaskSources,excerptLabel,needsMask,type MaterialRequestFields,type PreparedMaterials} from '../../../src/data/taskPreparation';
import type {Snapshot,Task} from '../../../src/data/types';
import {I} from './common';
import {PreparationFields} from './PreparationFields';
import {TaskMaterialSources} from './TaskMaterialSources';
import './worknote.css';
import './task-material-picker.css';

export type MaterialView='notes'|'project'|'write'|'review'|'execute'|'start'|'parallel'|'batch';
type Props={goal:string;fields?:MaterialRequestFields;value:TaskMaterialDraft;project?:Snapshot};
function summary(value:TaskMaterialDraft){
  const {content}=value;
  const names=new Map(content.excerpts.flatMap(row=>row.note?[[row.note.id,row.note.title] as const]:[]));
  const parts=[
    names.size>1?names.size+' 篇笔记':names.size?'《'+[...names.values()][0]+'》':'',
    content.excerpts.length?content.excerpts.length+' 段摘录':'',
    ...materialKinds.filter(kind=>content[kind].trim()).map(kind=>materialNames[kind]),
    draftFiles(value).length?draftFiles(value).length+' 份文件':'',
  ];
  return parts.filter(Boolean).join(' · ');
}

function MaterialPreview({content,placeholder}:{content:PreparedMaterials;placeholder?:string}){
  const groups:{key:string;title:string;lines:string[]}[]=[];
  for(const kind of materialKinds){
    const title=materialNames[kind];
    if(content[kind].trim())groups.push({key:kind,title,lines:[content[kind].trim()]});
    for(const row of content.excerpts)if(row.kind===kind){
      const key=JSON.stringify([kind,row.note?.id,row.source,!!row.masked]);
      const previous=groups.at(-1);
      if(previous?.key===key)previous.lines.push(row.text);
      else groups.push({key,title:[title,excerptLabel(row),row.masked?'已脱敏':''].filter(Boolean).join(' · '),lines:[row.text]});
    }
  }
  if(!groups.length&&!placeholder)return null;
  return <pre className={placeholder?'qprep-preview':undefined}>{groups.length?groups.map((group,i)=>
    <span key={i}>{i>0&&'\n\n'}<strong>{group.title}</strong>{'\n'+group.lines.join('\n')}</span>):placeholder}</pre>;
}

export function SavedTaskMaterialRow({project,task,busy,open}:{
  project:Snapshot;task:Task;busy?:boolean;open?:(view:MaterialView)=>void;
}){
  const {library}=useKnowledgeLibrary();
  const {fields,files}=taskCard(project,library,task);
  return <TaskMaterialRow project={project} goal={task.title} fields={fields} value={taskMaterialDraft(task)}
    other={hasTaskSources(task)||!!files.length} busy={busy} open={open}/>;
}

export function TaskMaterialRow({value,project,goal,fields,busy,open,other}:Props&{
  busy?:boolean;open?:(view:MaterialView)=>void;other?:boolean;
}){
  const filled=hasSelection(value);
  const hint=!other&&!hasDraftSource(value)&&materialQuestion(goal,fields,value.content);
  const row=useRef<HTMLElement>(null),previous=useRef(filled);
  useLayoutEffect(()=>{
    if(previous.current===filled)return;
    previous.current=filled;
    if(document.activeElement===document.body)row.current?.querySelector<HTMLButtonElement>('button')?.focus({preventScroll:true});
  },[filled]);
  if(!filled&&!open)return null;
  return <section ref={row} className="qtm-row" aria-label="任务素材" data-needed={hint||undefined}>
    {filled?<div className="qtm-pinned">
      <details>
        <summary><I n="chevron-right" size={14}/><span>{hint&&open?'已填要求':'任务素材'}</span><strong>{summary(value)}</strong></summary>
        <MaterialPreview content={value.content}/>
        {draftFiles(value).map((f,i)=><p key={i}><I n="attachment" size={14}/>{f.name} · {fileSize(f.size)}</p>)}
      </details>
      {open&&<button type="button" disabled={busy} onClick={()=>open(hint==='notes'?'notes':'review')} aria-haspopup="dialog">
        <I n={hint?'plus':'pencil'} size={14}/>{hint==='notes'?'选择笔记':hint?'添加素材':'编辑素材'}</button>}
    </div>:<>
      <div className="qtm-ask">{other?'补充素材':hint==='notes'?'要参考哪篇笔记？':'要用哪些素材？'}
        {!hint&&!other&&<small>选填</small>}
      </div>
      <div className="qtm-actions">
        <button type="button" disabled={busy} onClick={()=>open?.('notes')} aria-haspopup="dialog"><I n="document" size={15}/>选择笔记</button>
        {project&&<button type="button" disabled={busy} onClick={()=>open?.('project')} aria-haspopup="dialog"><I n="folder" size={15}/>项目资料</button>}
        <button type="button" disabled={busy} onClick={()=>open?.('write')} aria-haspopup="dialog"><I n="attachment" size={15}/>文字或文件</button>
      </div>
    </>}
  </section>;
}

const failure=(e:unknown)=>e instanceof Error?e.message:'素材未能保存，请重试。';
export function TaskMaterialPicker({goal,fields,task,project,value,view,locked=[],close,confirm,returnFocus}:Props&{
  task?:Task;view:MaterialView;returnFocus?:RefObject<HTMLButtonElement|null>;locked?:string[];close:()=>void;confirm:(draft:TaskMaterialDraft)=>Promise<void>|void;
}){
  const {library,ready,error:loadError}=useKnowledgeLibrary();
  const [initial]=useState(()=>value);
  const [draft,set]=useState(value);
  const [preview,show]=useState(false);
  const [error,issue]=useState('');
  const [busy,wait]=useState(false);
  const [closing,ask]=useState(false);
  const lock=useRef(false),upload=useRef<HTMLInputElement>(null);
  const {content}=draft;
  const invalid=useMemo(()=>new Set(ready?changedExcerpts(library,content).map(row=>row.key):[]),[library,ready,content.excerpts]);
  const flagged=content.excerpts.filter(needsMask);
  const filled=hasSelection(draft);
  const send=view==='execute'||view==='start';
  const onward=send||view==='parallel'||view==='batch';
  const current=project&&task?taskCard(project,library,task):undefined;
  const missing=onward&&!current?.files.length&&!hasDraftSource(draft)&&materialQuestion(goal,current?.fields??fields,content);
  const label=view==='batch'?'保存并继续':view==='start'?'保存并开始':view==='execute'?'创建并执行':
    view==='parallel'?'继续分工':project&&view==='review'?'保存素材':'确认素材';
  const skip=filled?(send?'不加原文，直接开始':'不加原文，继续'):view==='batch'?'不加素材，继续':view==='parallel'?'不加素材，继续分工':'不加素材，直接开始';
  function update(next:TaskMaterialDraft){
    set(next);issue('');ask(false);
  }
  function change(patch:Partial<PreparedMaterials>){update(editMaterialDraft(draft,patch))}
  function dismiss(){
    if(busy)return;
    if(preview){show(false);return}
    if(draft!==initial){ask(!closing);return}
    close();
  }
  function add(files:File[]){
    if(!files.length)return;
    try{
      checkPendingFiles(files,draftFiles(draft).length);
      update({...draft,uploads:[...draft.uploads,...files]});
    }catch(reason){issue(failure(reason))}
  }
  async function apply(){
    if(lock.current)return;
    lock.current=true;wait(true);issue('');
    try{
      await checkedDraft(draft,project?.project.id);
      await confirm(draft);
    }catch(reason){issue(failure(reason))}
    finally{wait(false);lock.current=false}
  }
  const linked=linkedOriginals(draft.content);
  const extra=<div className="qtm-files">
    <button type="button" onClick={()=>upload.current?.click()}><I n="attachment" size={15}/>添加文件</button>
    <input ref={upload} type="file" multiple hidden aria-label="添加任务文件" onChange={event=>{
      add(Array.from(event.target.files??[]));event.target.value='';
    }}/>
    {draft.files.map(file=><div key={file.id}>
      <I n="attachment" size={14}/><span>{file.name}</span><small>{linked.has(file.id)?'随项目资料附上':fileSize(file.size)}</small>
      {!linked.has(file.id)&&!locked.includes(file.id)&&<button type="button" className="icon" aria-label={'移除文件 '+file.name}
        onClick={()=>update({...draft,files:draft.files.filter(f=>f.id!==file.id)})}><I n="close" size={14}/></button>}
    </div>)}
    {draft.sources.flatMap(source=>source.files.map(file=><div key={source.id+file.id}>
      <I n="attachment" size={14}/><span>{file.name}</span><small>随项目资料附上</small>
    </div>))}
    {draft.noteFiles.map((row,i)=><div key={row.noteId+row.file.id}>
      <I n="document" size={14}/><span>{row.file.name}</span><small>笔记附件</small>
      <button type="button" aria-label={'移除文件 '+row.file.name} className="icon"
        onClick={()=>update({...draft,noteFiles:draft.noteFiles.filter((_,j)=>j!==i)})}><I n="close" size={14}/></button>
    </div>)}
    {draft.uploads.map((file,i)=><div key={i}>
      <I n="attachment" size={14}/><span>{file.name}</span><small>{fileSize(file.size)}</small>
      <button type="button" aria-label={'移除文件 '+file.name} className="icon"
        onClick={()=>update({...draft,uploads:draft.uploads.filter((_,j)=>i!==j)})}><I n="close" size={14}/></button>
    </div>)}
  </div>;
  return createPortal(<div className="qd-writing qprep qtm">
    <ModalDialog className="wide" aria-label="选择任务素材" onDismiss={dismiss} dismissOnBackdrop busy={busy}
      returnFocus={returnFocus} fallbackFocus=".qtm-row .qtm-pinned>button, .qtm-row .qtm-actions button"
      initialFocus={view==='write'?'.qprep-columns textarea':'.find input'}>
      <header><h2>{missing==='notes'?'要参考哪篇笔记？':'选择任务素材'}</h2>
        <DialogCloseButton label="关闭素材选择" onClick={dismiss} disabled={busy}/></header>
      <div className="modalBody">
        <div className="qprep-title">
          <h3 title={goal}>{goal.trim()||'为这项任务准备素材'}</h3>
          <button type="button" disabled={busy} aria-pressed={preview} onClick={()=>show(!preview)}>
            <I n={preview?'pencil':'document'} size={14}/>{preview?'继续编辑':'预览素材'}
          </button>
        </div>
        <p className="helper qprep-scope">{view==='batch'?'核对完本批素材后，任务会一起开始。':missing&&filled?'已填写要求，还没有提供原文。':onward&&!filled?'还没有选择素材。':''}点笔记可挑选段落、待办和附件。「加入正文」只取正文。执行时会带上项目相关背景。</p>
        {preview&&<div className="qtm-preview">
          <MaterialPreview content={content} placeholder="未添加文字素材"/>
          {draftFiles(draft).map((f,i)=><p key={i}>{f.name} · {fileSize(f.size)}</p>)}
        </div>}
        <div hidden={preview}>
          <PreparationFields value={content} change={change} invalid={invalid} busy={busy} defaultKind="data" extra={extra}
            source={kind=>loadError?<p role="alert">{loadError}</p>:!ready?<LoadingState>正在读取笔记</LoadingState>:
              <TaskMaterialSources project={project} kind={kind} library={library} value={content} change={change} initialCollection={view==='project'}
                noteFiles={draft.noteFiles} onNoteFile={(note,file)=>{
                  const remaining=draft.noteFiles.filter(row=>row.noteId!==note.id||row.file.id!==file.id);
                  if(remaining.length!==draft.noteFiles.length){update({...draft,noteFiles:remaining});return}
                  try{
                    checkPendingFiles([],draftFiles(draft).length+1);
                    update({...draft,noteFiles:[...remaining,selectNoteFile(note,file)]});
                  }catch(e){issue(failure(e))}
                }}
                onSource={item=>{
                  try{update(toggleProjectSource(draft,project!.project.id,item,kind))}catch(e){issue(failure(e))}
                }}/>}/>
        </div>
      </div>
      <footer>
        {!!flagged.length&&<p className="qprep-issue" role="status">{flagged.length} 份摘录可能含凭据。
          <button type="button" disabled={busy} onClick={()=>{change(maskExcerpts(content));show(true)}}>全部脱敏并预览</button></p>}
        {!!invalid.size&&<p className="qprep-issue" role="alert">原笔记或归属已变化，请移除失效摘录后重选。
          <button type="button" onClick={()=>{change({excerpts:content.excerpts.filter(v=>!invalid.has(v.key))});show(false)}}>移除失效摘录</button></p>}
        {error&&<p role="alert" className="qprep-issue">{error}</p>}
        {closing?<><span>放弃这次选材？</span><span className="grow"/>
          <button type="button" onClick={()=>ask(false)}>继续编辑</button>
          <button type="button" onClick={close}>放弃修改</button></>:<>
          <small aria-live="polite">{filled?summary(draft):'尚未添加素材'}</small><span className="grow"/>
          <button type="button" disabled={busy} onClick={close}>取消</button>
          <button type="button" className={filled&&!missing||!onward?'primary':'flat'} disabled={busy||!!invalid.size||!!flagged.length||!filled&&!hasSelection(value)&&!onward}
            onClick={()=>void apply()}>{busy?'正在处理…':onward&&(!filled||missing)?skip:label}
          </button>
        </>}
      </footer>
    </ModalDialog>
  </div>,document.body);
}

export function SavedTaskMaterialPicker({project,task,view,close,after,returnFocus}:{
  project:Snapshot;task:Task;view:MaterialView;returnFocus?:RefObject<HTMLButtonElement|null>;close:(scope?:string)=>void;after?:(scope:string)=>void;
}){
  const {api,refreshProjects,toast}=useWorkdeck();
  // Freeze the version the user opened, even while another window refreshes.
  const [base]=useState(()=>({project,task,value:taskMaterialDraft(task)}));
  return <TaskMaterialPicker returnFocus={returnFocus} goal={base.task.title} task={base.task} view={view} project={base.project} value={base.value}
    locked={base.task.inputs?.flatMap(i=>i.attachments?.map(f=>f.id)??[])??[]}
    close={()=>close()}
    confirm={async next=>{
      let expected=parallelScope(base.project,base.task);
      if(hasSelection(next)||hasSelection(base.value)){
        expected=await saveTaskMaterials(api,base.project,base.task,next);
        await refreshProjects().catch(()=>toast('素材已保存，请重新打开任务核对。','error'));
      }
      close(expected);
      if(after)after(expected);
      else if(view!=='start'&&view!=='batch')toast(hasSelection(next)?'素材已保存，尚未发送。':'已移除任务素材。');
    }}/>;
}

// A direct hand-off and a subproject batch can start tasks without opening
// their drawers. Resolve every question before sending the first task.
export function useTaskMaterialReview(){
  const {api}=useWorkdeck();
  type Review={project:Snapshot;task:Task;view:'start'|'batch'};
  const [request,show]=useState<Review>();
  const pending=useRef<((value?:string)=>void)|undefined>(undefined);
  const active=useRef(true);
  useEffect(()=>{
    active.current=true;
    return ()=>{active.current=false;pending.current?.();pending.current=undefined};
  },[]);
  function done(scope?:string){
    show(undefined);pending.current?.(scope);pending.current=undefined;
  }
  async function review(project:Snapshot,tasks:Task[],batch=false){
    if(!tasks.length)return project;
    const expected=new Map(tasks.map(t=>[t.id,parallelScope(project,t)]));
    for(const task of tasks){
      if(!await needsMaterialReview(project,task))continue;
      if(!active.current||pending.current)return;
      const scope=await new Promise<string|undefined>(resolve=>{
        pending.current=resolve;show({project,task,view:batch?'batch':'start'});
      });
      if(!scope)return;
      expected.set(task.id,scope);
    }
    const fresh=await readProjectById(api, project.project.id);
    if(!active.current)return;
    if(!fresh||tasks.some(task=>{
      const current=fresh.tasks[task.id];
      return !current||current.plannedAgentId!==task.plannedAgentId||parallelScope(fresh,current)!==expected.get(task.id);
    }))throw Error('任务或素材已变化，请核对后再开始。');
    return fresh;
  }
  return {review,dialog:request&&<SavedTaskMaterialPicker key={request.task.id} {...request} close={done}/>};
}
