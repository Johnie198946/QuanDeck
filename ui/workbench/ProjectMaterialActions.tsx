import {useMemo,useRef,useState} from 'react';
import {HomeTaskDialog} from '../../src/components/homepage/HomeTaskDialog';
import {Icon} from '../../src/components/ui/Icon';
import {DialogCloseButton,ModalDialog} from '../../src/components/ui/ModalDialog';
import {fileSize} from '../../src/data/outputFiles';
import {materialTargets,prepareTaskMaterials,taskMaterial,type ProjectTaskSource} from '../../src/data/projectTaskMaterials';
import {sendProjectSpaceTaskInput} from '../../src/data/projectTaskInput';
import {submissionInputId} from '../../src/data/projections/projectSpaceTaskActivity';
import type {ProjectCollectionItem} from '../../src/data/projections/projectSpaceCollection';
import type {Snapshot} from '../../src/data/types';
import {useWorkdeck} from '../../src/state/WorkdeckContext';
import './project-material-actions.css';

type Props={snapshot:Snapshot;items:ProjectCollectionItem[];onTask?:(taskId:string)=>void;
  onCreateFromNote?:(items:ProjectCollectionItem[],plan?:string)=>void;
  onDone?:()=>void;compact?:boolean;initialTaskId?:string};

export function ProjectMaterialActions({snapshot,items,onTask,onDone,compact,initialTaskId,onCreateFromNote}:Props) {
  const [handoff,open]=useState<{newTask:boolean;sources:ProjectTaskSource[];plan?:string}>();
  const projectId=snapshot.project.id;
  function start(newTask:boolean){
    if(newTask&&onCreateFromNote){onCreateFromNote(items);return;}
    open({newTask,sources:items.map(item=>taskMaterial(projectId,item))});
  }
  const done=(id:string)=>{open(undefined);onDone?.();onTask?.(id);};
  if(!items.length&&!handoff)return null;
  return <div className="qpm-material-actions">
    <button type="button" className="qsc-create-task" onClick={()=>start(true)}>
      <Icon name="plus" size={14}/>{compact?'建任务':'用此资料建任务'}</button>
    <button type="button" onClick={()=>start(false)}><Icon name="reply" size={14}/>{compact?'继续任务':'继续已有任务'}</button>
    {handoff&&(handoff.newTask?<HomeTaskDialog projects={[snapshot]} initialProject={projectId} projectLocked
      materials={handoff.sources} initialPlan={handoff.plan} onClose={()=>open(undefined)} onCreated={done}/>:
      <ContinueTask snapshot={snapshot} sources={handoff.sources} initialTaskId={initialTaskId}
        onClose={()=>open(undefined)} onNew={(sources,plan)=>{
          if(!onCreateFromNote){open({sources,plan,newTask:true});return;}
          // Keep the actual material selection and any typed instruction when
          // switching from continuing a task to creating one in the note.
          open(undefined);
          onCreateFromNote(items.filter(item=>sources.some(source=>source.id===item.id)),plan);
        }} onDone={done}/>)}
  </div>;
}

function ContinueTask({snapshot,sources,initialTaskId,onClose,onNew,onDone}:{
  snapshot:Snapshot;sources:ProjectTaskSource[];initialTaskId?:string;onNew:(selected:ProjectTaskSource[],plan:string)=>void;onClose:()=>void;onDone:(id:string)=>void;
}){
  const {api,toast,refreshProjects}=useWorkdeck();
  const [pick,setPick]=useState(initialTaskId),[query,search]=useState(''),[text,write]=useState('');
  const [selected,select]=useState(sources);
  const [error,fail]=useState(''),[busy,setBusy]=useState(false);
  const locked=useRef(false),requestId=useRef(crypto.randomUUID());
  const targets=useMemo(()=>materialTargets(snapshot),[snapshot]);
  const active=targets.find(item=>item.id===pick);
  const filtered=targets.filter(t=>t.title.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  const projectId=snapshot.project.id;
  async function submit(send:boolean){
    if(locked.current||!active||!selected.length)return;
    locked.current=true;setBusy(true);fail('');
    const id=active.id;
    let saved=false;
    try{
      const attachments=await prepareTaskMaterials(api,projectId,selected);
      const current=(await api.listProjects()).find(row=>row.project.id===projectId&&!row.project.deletedAt);
      const target=current&&materialTargets(current).find(item=>item.id===id);
      if(!target||active.version!==target.version||send&&(!target.agent||target.session!==active.session))
        throw Error('任务或执行者已变化，请重新打开核对。');
      const content=[text.trim(),...selected.map(row=>row.background)].filter(Boolean).join('\n\n');
      const inputId=send?submissionInputId(requestId.current):requestId.current;
      const response=await api.addTaskInput(projectId,id,content,inputId,attachments,{
        expectedTaskVersion:target.version,materialRefs:selected.map(row=>row.fingerprint)});
      if(!response.ok)throw Error(response.message||'资料暂未保存。');
      saved=true;
      if(send)await sendProjectSpaceTaskInput(api,projectId,id,undefined,inputId,target.session);
      toast(send?'Agent 已接收本次补充。':'已添加到任务，尚未发送。');
    }catch(reason){
      const message=reason instanceof Error?reason.message:'操作未完成，请重试。';
      if(saved)toast('补充已保存，请在原任务查看受理状态。'+message,'error',6500);
      else fail(message);
    }finally{
      if(saved){
        try{await refreshProjects();}catch{toast('资料已保存，请重新打开任务查看。','error');}
        onDone(id);
      }
      locked.current=false;
      setBusy(false);
    }
  }
  return <ModalDialog className="qpm-dialog qpm-handoff" aria-label="继续已有任务" onDismiss={onClose} busy={busy}
    initialFocus={initialTaskId?'textarea':targets.length>5?'input[type=search]':'[data-target]'}>
    <header><div><small>{snapshot.project.name}</small><h2>继续已有任务</h2></div>
      <DialogCloseButton label="关闭资料交接" onClick={onClose} disabled={busy}/></header>
    <div className="qpm-form-body">
      <fieldset disabled={busy}>
        <legend>本次资料 · {selected.length}</legend>
        {sources.map(row=><div className="qpm-source" key={row.id}>
          <label><input type="checkbox" checked={selected.includes(row)} onChange={e=>select(e.target.checked?
            [...selected,row]:selected.filter(source=>source!==row))}/><span>{row.title}</span>
            <small>{row.files.length?row.files.length+' 份原件 · '+fileSize(row.files.reduce((n,file)=>n+file.size,0)):'文字'}</small>
          </label>
          {(row.background.includes('\n')||row.files.length>1)&&<details><summary>查看将提交的内容</summary>
            <p>{row.background}</p>{row.files.map(file=><p key={file.id}>{file.name} · {fileSize(file.size)}</p>)}</details>}
        </div>)}
      </fieldset>
      <fieldset disabled={busy}>
        <legend>选择任务</legend>
        {targets.length>5&&<input type="search" placeholder="搜索本项目的任务" aria-label="搜索本项目的任务" value={query}
          onChange={e=>{search(e.target.value);setPick(undefined);}}/>}
        <div className="qpm-targets">
          {filtered.map(t=><button type="button" data-target key={t.id} aria-pressed={pick===t.id}
            onClick={()=>{setPick(t.id);fail('');}}>
            <Icon name={pick===t.id?'check-circle':'check-square'} size={17}/>
            <span>{t.title}<small>{[t.group,t.agent].filter(Boolean).join(' · ')}</small></span><small>{t.status}</small>
          </button>)}
        </div>
        {!targets.length?<p>此项目没有可继续的任务。已结束的任务需先重新打开，也可以用资料新建任务。</p>:
          !filtered.length&&<p>没有找到相符的任务。</p>}
      </fieldset>
      {!!targets.length&&<label>这次需要做什么？
        <textarea value={text} rows={3} disabled={busy} maxLength={2000} onChange={e=>write(e.target.value)}
          placeholder="例如，对照上一版标出变化，更新交付清单并列出新风险。"/>
      </label>}
      {active&&<p>{active.agent?'将沿用 '+active.agent+' 的任务上下文。只添加资料时不会立即发送。':
        '资料会保存在「'+active.title+'」。可在任务面板核对执行者和启动方式。'}</p>}
      {error&&<p role="alert">{error}</p>}
    </div>
    <footer><button type="button" onClick={()=>onNew(selected,text)} disabled={busy||!selected.length}>新建任务</button>
      {!!targets.length&&<button type="button" className={active?.agent?'':'qr-primary-action'}
        onClick={()=>void submit(false)} disabled={!active||busy||!selected.length}>添加到任务</button>}
      {active?.agent&&<button className="qr-primary-action" type="button" disabled={busy||!selected.length}
        onClick={()=>void submit(true)}><Icon name="send" size={15}/>交给 Agent 继续</button>}
    </footer>
  </ModalDialog>;
}
