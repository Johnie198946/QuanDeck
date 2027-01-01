import {TaskMaterialPicker,TaskMaterialRow,type MaterialView} from '../../../ui/workbench/worknote/TaskMaterialPicker';
import {checkedDraft,hasSelection,taskMaterialDraft} from '../../data/taskMaterialDraft';
import {PlanIllustration} from './PlanIllustration';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ProjectEmptyArt } from '../../../ui/workbench/ProjectSignals';
import { useWorkdeck } from '../../state/WorkdeckContext';
import {
  clearProjectDraft, emptyProjectDraft, projectDraftInput, readProjectDraft, storeProjectDraft,
  type CreationDraft, type SavedProjectDraft,
} from '../../data/projectIntake';
import { ProjectPurpose } from './ProjectPurpose';
import { ProjectConflictActions, ProjectFiles } from './ProjectIntakeFields';
import { Icon } from '../ui/Icon';
import { LoadingState } from '../ui/LoadingState';
import './project-create.css';

export function ProjectCreatePage({onCancel,onCreated,collectionNoteId}: {
  onCancel:()=>void;
  onCreated:(projectId:string,projectName:string)=>void;
  collectionNoteId?: string;
}) {
  const {api,refreshProjects,switchProject,toast} = useWorkdeck();
  const draftKey = collectionNoteId ? 'note-favorite-' + collectionNoteId : 'guided-project';
  const [draft,setDraft] = useState<SavedProjectDraft>(emptyProjectDraft);
  const [picking,pick]=useState<MaterialView>();
  const selection={...taskMaterialDraft(),...draft.firstTaskMaterials};
  const [advanced,setAdvanced] = useState(false);
  const [ready,setReady] = useState(false);
  const [restoredFields,setRestoredFields] = useState({supplement:false,meta:false});
  const goalField = useRef<HTMLTextAreaElement>(null);
  const [isBusy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [creationConflict,setCreationConflict] = useState<{id:string;name:string}>();
  const pendingDraft = useRef<SavedProjectDraft | undefined>(undefined);
  const lastStored = useRef<SavedProjectDraft | undefined>(undefined);
  const writing = useRef<SavedProjectDraft | undefined>(undefined);
  const created = useRef(false);
  const lock = useRef(false);

  useEffect(()=>{
    let active = true;
    void readProjectDraft(draftKey).then(saved=>{
      if (!active || !saved) return;
      const {analysis,...fields} = saved;
      const current = analysis?.sourceId && Array.isArray(analysis.recommendations) && Array.isArray(analysis.attachments);
      // Keep saved task trees and supplements. Stale suggestions must not block a quick draft.
      const restored={...emptyProjectDraft(),...fields,supplement:fields.supplement ?? '',analysis:current && !saved.needsUpdate ? analysis : undefined};
      lastStored.current = restored;
      setRestoredFields({supplement:!!restored.supplement,meta:!!(restored.deadline || restored.owner)});
      setAdvanced(!!(restored.goal || restored.context || restored.supplement || restored.files.length ||
        restored.tasks.length || restored.template || restored.owner || restored.deadline || restored.analysis));
      setDraft(restored);
    }).catch(()=>{if(active)setError('暂时无法读取项目草稿。');}).finally(()=>{if(active)setReady(true);});
    return ()=>{active=false;};
  },[draftKey]);
  useLayoutEffect(()=>{
    if (!ready) return;
    const filled = draft.name || draft.firstTask || draft.firstTaskMaterials || draft.goal || draft.deadline || draft.owner || draft.files.length ||
      draft.tasks.length || draft.context || draft.supplement || draft.template;
    pendingDraft.current = filled || lastStored.current || writing.current ? draft : undefined;
  },[ready,draft]);
  const saveDraft = useCallback(async (value:SavedProjectDraft)=>{
    writing.current=value;
    try{
      await storeProjectDraft(draftKey,value);
      lastStored.current=value;
    }finally{
      if(writing.current===value)writing.current=undefined;
    }
  },[draftKey]);
  const persist = useCallback(()=>{
    const value=pendingDraft.current;
    if(!value||value===lastStored.current||value===writing.current||created.current)return;
    void saveDraft(value).catch(()=>toast('项目草稿未能保存，请检查本机存储','error'));
  },[saveDraft,toast]);
  // Starting an IndexedDB open on pagehide alone loses drafts on reload.
  // Save file selections immediately and coalesce ordinary typing.
  useEffect(()=>{if(ready)persist()},[ready,draft.files,draft.firstTaskMaterials,persist]);
  useEffect(()=>{
    if(!ready)return;
    const timer=window.setTimeout(persist,320);
    return ()=>window.clearTimeout(timer);
  },[ready,draft,persist]);
  useEffect(()=>{
    const hidden=()=>{if(document.hidden)persist()};
    document.addEventListener('visibilitychange',hidden);
    window.addEventListener('pagehide',persist);
    return () => {
      document.removeEventListener('visibilitychange',hidden);
      window.removeEventListener('pagehide',persist);
      persist();
    };
  },[persist]);

  const update = <K extends keyof CreationDraft>(field: K,value: CreationDraft[K])=>{
    setDraft(prev=>({
      ...prev,[field]:value,
      ...(['name','goal','files','context','supplement','deadline','firstTask'].includes(field)
        ? {analysis:undefined,omitted:[],needsUpdate:false} : {}),
    }));
    setError('');
  };
  const hasPlan = !!(draft.tasks.length || draft.analysis);
  const keepPlan = hasPlan && !draft.skipSavedPlan;
  const create = async () => {
    if(lock.current) return;
    if ([draft.context.trim(),draft.supplement.trim()].filter(Boolean).join('\n\n').length > 16000) {
      setAdvanced(true);setError('背景和补充合计最多 16000 字，请精简后重试。');return;
    }
    if(!draft.name.trim()) {setError('请填写项目名称');return;}
    if (keepPlan && !draft.goal.trim()) {
      setAdvanced(true);
      setError('请填写项目目标，或取消沿用草稿中的任务。');
      requestAnimationFrame(()=>goalField.current?.focus());
      return;
    }
    lock.current = true;
    setBusy(true);setError('');setCreationConflict(undefined);
    try {
      if(!keepPlan&&draft.firstTaskMaterials){
        if(!draft.firstTask?.trim())throw Error('已添加素材，请填写第一项任务或移除素材。');
        await checkedDraft(selection);
      }
      const input = keepPlan ? draft : {...draft,tasks:[],analysis:undefined};
      const receipt = await api.createProject(await projectDraftInput(input,undefined,'quick'));
      if (receipt.conflictingProject) setCreationConflict(receipt.conflictingProject);
      if (!receipt.ok || !receipt.projectId) {
        // Another window can clear the shared draft when its own project
        // succeeds. Confirm this form is durable before suggesting a reload.
        try{await saveDraft(draft)}
        catch{throw Error('项目未创建，草稿也未能保存。请保留当前页面，检查本机存储后重试。')}
        throw Error(receipt.message || '项目未能创建');
      }
      created.current = true;
      await clearProjectDraft(draftKey).catch(()=>{});
      if (collectionNoteId) {
        await refreshProjects().catch(()=>toast('项目列表暂未刷新。','error'));
      } else {
        await refreshProjects();
        await switchProject(receipt.projectId);
      }
      toast('项目已创建');
      onCreated(receipt.projectId,draft.name.trim());
    } catch(cause) {setError(cause instanceof Error?cause.message:'项目未能创建');}
    finally {lock.current=false;setBusy(false);}
  };
  const usePreviouslyCreated = async () => {
    if (!creationConflict || lock.current) return;
    lock.current=true;setBusy(true);
    const retained={...draft,id:crypto.randomUUID()};
    try {
      await storeProjectDraft(draftKey,retained);
      if (!collectionNoteId && !await switchProject(creationConflict.id)) throw Error('项目无法打开，本次填写已保存为草稿。');
      created.current=true;
      onCreated(creationConflict.id,creationConflict.name);
    } catch(cause) { setError(cause instanceof Error ? cause.message : '本次填写未能保存为草稿，请重试。'); }
    finally { lock.current=false;setBusy(false); }
  };

  const named = !!draft.name.trim();
  const hasDetails = !!(draft.firstTask?.trim() || keepPlan || draft.goal.trim()
    || draft.context.trim() || draft.files.length || draft.template);
  const backLabel = collectionNoteId ? '返回收藏项目选择' : '返回项目管理';
  if(!ready) return <LoadingState size="page">正在读取项目草稿</LoadingState>;
  return <main className="qp-quick" aria-label="新建项目" onKeyDown={event=>{
    if(event.key!=='Escape'||isBusy||picking||event.defaultPrevented||event.nativeEvent.isComposing)return;
    event.preventDefault();event.stopPropagation();onCancel();
  }}>
    <button className="qp-quick-back" data-qd-dismiss type="button" onClick={onCancel} disabled={isBusy} aria-label={backLabel}>
      <Icon name="chevron-left" size={16}/>{collectionNoteId?'返回收藏':'项目管理'}</button>
    <form onBlur={persist} onSubmit={event=>{event.preventDefault();void create()}}>
      <header>
        <h1>新建项目</h1>
        <span className="qp-journey" aria-hidden="true" data-named={named || undefined}
          data-planned={(named && hasDetails) || undefined}>
          <PlanIllustration/>
          <ProjectEmptyArt/>
        </span>
      </header>
      <fieldset disabled={isBusy}>
        <label className="qp-quick-field">项目名称
          <input autoFocus required maxLength={80} value={draft.name} placeholder="例如，春季新品发布" onChange={e=>update('name',e.target.value)}/>
        </label>
        {hasPlan && <div className="qp-restored-plan">
          <label><input type="checkbox" checked={keepPlan} onChange={event=>{
            const skipSavedPlan = !event.target.checked;
            setDraft(previous=>({...previous,skipSavedPlan}));
            setError('');
          }}/>沿用草稿中的任务</label>
          {keepPlan && draft.analysis?.summary && <p>{draft.analysis.summary}</p>}
          {keepPlan && <ul>{draft.tasks.filter(task=>task.include).map(task=>
            <li key={task.key}>{task.title}</li>)}</ul>}
        </div>}
        {!keepPlan&&<label className="qp-quick-field"><span>第一项任务 <small>选填</small></span>
          <input maxLength={200} value={draft.firstTask??''} placeholder="例如，确认发布会场地" onChange={e=>update('firstTask',e.target.value)}/>
        </label>}
        {!keepPlan&&(draft.firstTask?.trim()||draft.firstTaskMaterials)&&<>
          <TaskMaterialRow goal={draft.firstTask??''} value={selection} busy={isBusy} open={pick}/>
          {picking&&<TaskMaterialPicker value={selection} goal={draft.firstTask??''} view={picking} close={()=>pick(undefined)}
            confirm={next=>{
              update('firstTaskMaterials',hasSelection(next)?{content:next.content,uploads:next.uploads,noteFiles:next.noteFiles}:undefined);
              pick(undefined);
            }}/>}
        </>}
        <details className="qp-quick-options" open={advanced || undefined} onToggle={event=>setAdvanced(event.currentTarget.open)}>
          <summary><Icon name="chevron-right" size={14}/>项目目标、附件与更多选项</summary>
          <div className="qp-quick-extra qdesk-enter">
            <label className="qp-quick-field">项目目标
              <textarea ref={goalField} maxLength={2000} rows={2} value={draft.goal} placeholder="希望达成什么结果？" onChange={e=>update('goal',e.target.value)}/>
            </label>
            <label className="qp-quick-field">背景与限制
              <textarea maxLength={16000} rows={2} value={draft.context} onChange={e=>update('context',e.target.value)}/>
            </label>
            {restoredFields.supplement && <label className="qp-quick-field">已保存的补充
              <textarea maxLength={16000} rows={2} value={draft.supplement} onChange={e=>update('supplement',e.target.value)}/>
            </label>}
            {restoredFields.meta && <div className="qp-intake-meta">
              <label className="qp-quick-field">负责人<input maxLength={40} value={draft.owner} onChange={e=>update('owner',e.target.value)}/></label>
              <label className="qp-quick-field">截止日期<input type="date" value={draft.deadline} onChange={e=>update('deadline',e.target.value)}/></label>
            </div>}
            <ProjectFiles value={draft} update={update} disabled={isBusy} onError={setError}/>
            <ProjectPurpose name={draft.name} goal={draft.goal} value={draft.template} onChange={v=>update('template',v)} disabled={isBusy}/>
          </div>
        </details>
      </fieldset>
      {error && <p role="alert">{error}</p>}
      {creationConflict && <ProjectConflictActions disabled={isBusy} onUse={()=>void usePreviouslyCreated()} onNew={()=>{update('id',crypto.randomUUID());setCreationConflict(undefined);setError('');}}/>}
      <footer>
        <button className="qr-primary-action" type="submit" disabled={isBusy||!named}>{isBusy?'正在创建…':'创建项目'}<Icon name="arrow-right" size={16}/></button>
      </footer>
    </form>
  </main>;
}
