import { useSurfaceChange } from '../ui/surfaceMotion';
import {PlanIllustration} from './PlanIllustration';
import {ProjectEmptyArt} from '../../../ui/workbench/ProjectSignals';
import { useEffect, useLayoutEffect, useRef, useState, type DragEvent, type RefObject } from 'react';
import { useWorkdeck } from '../../state/WorkdeckContext';
import { desktopHost } from '../../integration/desktop';
import { readPlanTasks } from '../../data/projectWorkflow';
import {
  clearProjectDraft, emptyProjectDraft, projectDraftInput, projectFileInputs, readProjectDraft, storeProjectDraft,
  type CreationDraft, type CreationStep, type SavedProjectDraft,
} from '../../data/projectIntake';
import {ProjectPurpose} from './ProjectPurpose';
import { ProjectConflictActions, ProjectIntakeFields, ProjectFiles } from './ProjectIntakeFields';
import { Icon } from '../ui/Icon';
import './project-create.css';
import type { TaskDraft } from '../../data/types';
import type { ProjectAnalysis } from '../../data/projectAnalysis';

function newDraft(parentKey?: string, title = ''): TaskDraft {
  return {key:crypto.randomUUID(), title, expected:'', owner:'unassigned', deps:[], lineIds:[], include:true, phase:'执行', parentKey};
}
function removeDraft(tasks: TaskDraft[], key: string) {
  const parent = tasks.find(task => task.key === key)?.parentKey;
  return tasks.filter(task => task.key !== key).map(task => ({
    ...task, parentKey:task.parentKey === key ? parent : task.parentKey,
    deps:task.deps.filter(dependency => dependency !== key),
  }));
}
function tryDraftTree(tasks: TaskDraft[]) {
  // An unfinished title or acceptance field can be entered after arranging the tree.
  const valid = readPlanTasks(tasks.map(task => ({...task,title:task.title || '未命名任务',goal:task.goal?.trim()||undefined,criteria:undefined,expected:task.expected || '待填写'})));
  const byKey = new Map(tasks.map(task => [task.key,task]));
  return (valid ?? []).map(task=>byKey.get(task.key)!);
}
function draftDepth(task: TaskDraft, tasks: Map<string,TaskDraft>) {
  let depth = 0;
  for (let parent = task.parentKey; parent && depth < tasks.size; parent = tasks.get(parent)?.parentKey) depth++;
  return depth;
}
interface DispatchProjectForm {
  initial: SavedProjectDraft;
  draftKey: string;
  workspacePath?: string;
  backRef: RefObject<HTMLButtonElement | null>;
  onReturn: (draft: SavedProjectDraft) => void;
}
export function ProjectCreatePage({onCancel,onCreated,dispatch,collectionNoteId}: {
  onCancel:()=>void;
  onCreated:(projectId:string,projectName:string,retained?:SavedProjectDraft)=>void;
  dispatch?: DispatchProjectForm;
  collectionNoteId?: string;
}) {
  const {api,refreshProjects,switchProject,toast} = useWorkdeck();
  const [draft,setDraft] = useState<CreationDraft>(()=>dispatch?.initial ?? emptyProjectDraft());
  const guided = !dispatch && document.documentElement.dataset.workbench === 'desktop';
  const draftKey = dispatch?.draftKey ?? (collectionNoteId ? 'note-favorite-' + collectionNoteId : guided ? 'guided-project' : 'current');
  const initialDraft = dispatch?.initial;
  const backRef = dispatch?.backRef;
  const [ready,setReady] = useState(false);
  const [step,setStep] = useState<CreationStep>(1);
  const steps = useSurfaceChange<HTMLFieldSetElement>(step, 'step');
  const [furthest,setFurthest] = useState<CreationStep>(1);
  const showStep = (next: CreationStep) => {
    setStep(next);
    setFurthest(previous => previous > next ? previous : next);
    setError('');
  };
  const [analysis,setAnalysis] = useState<ProjectAnalysis>();
  const [needsUpdate,setNeedsUpdate] = useState(false);
  const [omitted,setOmitted] = useState<string[]>([]);
  const [analyzing,setAnalyzing] = useState(false);
  const analysisSequence = useRef(0);
  const inflight = useRef(false);
  const [selected,setSelected] = useState('');
  const [undo,setUndo] = useState<TaskDraft[][]>([]);
  const [isBusy,setBusy] = useState(false);
  const [message,setMessage] = useState('');
  const [error,setError] = useState('');
  const [creationConflict,setCreationConflict] = useState<{id:string;name:string}>();
  const pendingDraft = useRef<SavedProjectDraft | undefined>(undefined);
  const lastStored = useRef<SavedProjectDraft | undefined>(undefined);
  const created = useRef(false);
  const drag = useRef('');
  const lock = useRef(false);
  const labels = new Map(draft.tasks.map(task=>[task.key,task]));
  const current = labels.get(selected);
  const background = [draft.context.trim(),draft.supplement.trim()].filter(Boolean).join('\n\n');
  const confirmed = analysis && !needsUpdate ? analysis : undefined;
  useEffect(()=>{
    let active = true;
    const initial = initialDraft ? Promise.resolve(initialDraft) : readProjectDraft(draftKey);
    void initial.then(saved=>{
      if (!active || !saved) return;
      const {step,furthest,analysis,selected,needsUpdate,omitted,...data} = saved;
      lastStored.current = saved;
      const resumed = step || (data.tasks.length ? 3 : 1);
      setDraft({...data,supplement:data.supplement ?? ''});
      setStep(resumed);
      setFurthest(furthest || resumed);
      setSelected(data.tasks.find(task => task.key === selected)?.key ?? data.tasks[0]?.key ?? '');
      // Older drafts stored suggestions without a grounded knowledge review.
      if (analysis?.sourceId && Array.isArray(analysis.recommendations) && Array.isArray(analysis.attachments)) {
        setAnalysis(analysis); setNeedsUpdate(!!needsUpdate);
        setOmitted(omitted ?? []);
      }
    }).catch(()=>{}).finally(()=>{if(active)setReady(true);});
    return ()=>{active=false;analysisSequence.current++;inflight.current=false;};
  },[draftKey,initialDraft]);
  useEffect(()=>{
    if (ready) backRef?.current?.focus();
  },[ready,backRef]);
  useLayoutEffect(()=>{
    if (!ready) return;
    const hasContent = draft.name || draft.firstTask || draft.goal || draft.deadline || draft.owner || draft.files.length || draft.tasks.length || draft.context || draft.supplement;
    pendingDraft.current = hasContent || lastStored.current ? {...draft,step,furthest,selected,analysis,needsUpdate,omitted} : undefined;
  },[ready,draft,step,furthest,selected,analysis,needsUpdate,omitted]);
  useEffect(()=>{
    const persist = () => {
      const value = pendingDraft.current;
      if (!value || value === lastStored.current || created.current) return;
      void storeProjectDraft(draftKey,value).then(()=>{
        lastStored.current = value;
      }).catch(()=>toast('项目草稿未能保存，请检查本机存储','error'));
    };
    window.addEventListener('pagehide',persist);
    return () => {window.removeEventListener('pagehide',persist);persist();};
  },[toast,draftKey]);
  const update = <K extends keyof CreationDraft>(field: K,value: CreationDraft[K])=>{
    setDraft(prev=>({...prev,[field]:value}));
    setMessage('');
    if (['name','goal','files','context','supplement','deadline','firstTask'].includes(field)) {
      analysisSequence.current++;
      inflight.current=false; setAnalyzing(false); setError('');
      if (field==='supplement') setNeedsUpdate(true);
      else {setAnalysis(undefined);setOmitted([]);setNeedsUpdate(false);}
    }
  };
  const setTasks = (tasks:TaskDraft[])=>{
    try {
      const ordered = tryDraftTree(tasks);
      setUndo(prev=>[...prev.slice(-24),draft.tasks]);
      update('tasks',ordered);
      setError('');
    } catch(cause) {setError(String(cause instanceof Error?cause.message:cause));}
  };
  const edit = (key:string, patch:Partial<TaskDraft>) => update('tasks',draft.tasks.map(task=>task.key===key?{...task,...patch}:task));
  const add = (parentKey?: string, title?: string) => {
    if (draft.tasks.length >= 100) return;
    const task = newDraft(parentKey,title);
    setTasks([...draft.tasks,task]);
    setSelected(task.key);
  };
  const reorder = (from:string,target:TaskDraft,event:DragEvent) => {
    if (!from||from===target.key) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const dropInside = event.clientX > bounds.left + 60;
    const before = event.clientY < bounds.top + bounds.height / 2;
    const source = labels.get(from);
    if (!source) return;
    const rows = draft.tasks.filter(task=>task.key!==from);
    const index = rows.findIndex(task=>task.key===target.key);
    rows.splice(index + (before ? 0 : 1), 0, {...source,parentKey:dropInside ? target.key : target.parentKey});
    setTasks(rows);
  };
  const runAnalysis = async () => {
    if (lock.current || inflight.current) return;
    const analyze = desktopHost()?.analyzeProject;
    if (!analyze) {setError('这里尚未连接 AI。可在桌面版连接 Agent 后重试，或继续手动创建。');return;}
    if (background.length > 16000) {setError('背景和补充合计最多 16000 字，请精简后重试。');return;}
    const ticket = ++analysisSequence.current;
    inflight.current=true; setAnalyzing(true); setError(''); setMessage('');
    try {
      const files = await projectFileInputs(draft.files);
      if (analysisSequence.current !== ticket) return;
      const questions = needsUpdate && draft.supplement.trim() ? analysis?.questions : undefined;
      const result = await analyze({
        name:draft.name.trim(),goal:draft.goal.trim(),information:background,deadline:draft.deadline,files,
        ...(questions?.length ? {previousQuestions:questions} : {}),
      });
      if (analysisSequence.current !== ticket) return;
      if (!result?.sourceId || !Array.isArray(result.recommendations) || !Array.isArray(result.attachments)) throw Error('没有收到完整的 AI 需求理解，请重试。');
      setAnalysis(result);setNeedsUpdate(false);
      setOmitted(previous => previous.filter(id=>result.recommendations!.some(row=>row.id===id)));
    } catch(cause) {
      if (analysisSequence.current===ticket) setError(cause instanceof Error?cause.message:'AI 暂时没有回复，请重试。');
    } finally {
      if (analysisSequence.current===ticket) {inflight.current=false;setAnalyzing(false);}
    }
  };
  const advance = () => {
    if (!draft.name.trim() || !draft.goal.trim()) {setError('请填写项目名称和目标');return;}
    showStep(2);
    if (!confirmed) void runAnalysis();
  };
  const save = async () => {
    const value = pendingDraft.current ?? {...draft,step,furthest,selected,analysis,needsUpdate,omitted};
    try {await storeProjectDraft(draftKey,value);lastStored.current=value;setMessage('草稿已保存');}
    catch {setError('草稿未能保存，请检查本机存储');}
  };
  const create = async () => {
    if(lock.current || inflight.current) return;
    if (background.length > 16000) {setError('背景和补充合计最多 16000 字，请精简后重试。');setStep(1);return;}
    if (analysis && needsUpdate) {setError('请先更新需求理解，再创建项目。');setStep(2);return;}
    if(!draft.name.trim()||!guided&&!draft.goal.trim()) {setError(guided?'请填写项目名称':'请填写项目名称和目标');setStep(1);return;}
    lock.current = true;
    setBusy(true);setError('');setCreationConflict(undefined);
    try {
      const receipt = await api.createProject(await projectDraftInput({...draft,analysis,needsUpdate,omitted},dispatch?.workspacePath,guided?'quick':undefined));
      if (receipt.conflictingProject) setCreationConflict(receipt.conflictingProject);
      if (!receipt.ok || !receipt.projectId) throw Error(receipt.message || '项目未能创建');
      created.current = true;
      await clearProjectDraft(draftKey).catch(()=>{});
      if (dispatch || collectionNoteId) {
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
    const retained={...draft,id:crypto.randomUUID(),step,furthest,selected,analysis,needsUpdate,omitted,workspacePath:dispatch?.workspacePath};
    try {
      await storeProjectDraft(draftKey,retained);
      if (!dispatch && !collectionNoteId && !await switchProject(creationConflict.id)) throw Error('项目无法打开，本次填写已保存为草稿。');
      created.current=true;
      onCreated(creationConflict.id,creationConflict.name,retained);
    } catch(cause) { setError(cause instanceof Error ? cause.message : '本次填写未能保存为草稿，请重试。'); }
    finally { lock.current=false;setBusy(false); }
  };
  const backLabel = dispatch ? '返回笔记派工' : collectionNoteId ? '返回收藏项目选择' : '返回项目管理';
  const back = () => {
    if (dispatch) dispatch.onReturn({...draft,step,furthest,selected,analysis,needsUpdate,omitted});
    else onCancel();
  };
  if(!ready) return <main className="qp-create" aria-busy="true"><h1>新建项目</h1></main>;
  if (guided) {
    const advanced=!!(lastStored.current?.goal||lastStored.current?.context||lastStored.current?.files.length||lastStored.current?.template);
    const named = !!draft.name.trim();
    const hasDetails = !!(draft.firstTask?.trim() || draft.tasks.length || draft.goal.trim()
      || draft.context.trim() || draft.files.length || draft.template);
    return <main className="qp-quick" aria-label="新建项目" onKeyDown={event=>{
      if(event.key!=='Escape'||isBusy||event.defaultPrevented||event.nativeEvent.isComposing)return;
      event.preventDefault();event.stopPropagation();back();
    }}>
      <button className="qp-quick-back" data-qd-dismiss type="button" onClick={back} disabled={isBusy} aria-label={backLabel}>
        <Icon name="chevron-left" size={16}/>{collectionNoteId?'返回收藏':'项目管理'}</button>
      <form onSubmit={event=>{event.preventDefault();void create()}}>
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
          {!draft.tasks.length&&<label className="qp-quick-field"><span>第一项任务 <small>选填</small></span>
            <input maxLength={200} value={draft.firstTask??''} placeholder="例如，确认发布会场地" onChange={e=>update('firstTask',e.target.value)}/>
          </label>}
          <details className="qp-quick-options" open={advanced||undefined}>
            <summary><Icon name="chevron-right" size={14}/>项目目标、附件与更多选项</summary>
            <div className="qp-quick-extra qdesk-enter">
              <label className="qp-quick-field">项目目标
                <textarea maxLength={2000} rows={2} value={draft.goal} placeholder="希望达成什么结果？" onChange={e=>update('goal',e.target.value)}/>
              </label>
              <label className="qp-quick-field">背景与限制
                <textarea maxLength={16000} rows={2} value={draft.context} onChange={e=>update('context',e.target.value)}/>
              </label>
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
  return <main className="qp-create">
    <header className="qp-head"><button className="qp-icon" type="button" ref={backRef} aria-label={backLabel} title={backLabel} onClick={back} disabled={isBusy}><Icon name="chevron-left" size={19}/></button><h1 id="qp-create-heading">新建项目</h1></header>
    {dispatch && <p className="qp-return-note">确认创建后将返回笔记派工，你可以继续发送原选段。</p>}
    <fieldset ref={steps} disabled={isBusy} className="qp-form-steps">
      <section className="qp-panel qp-step">
        <button type="button" className="qp-step-title" onClick={()=>showStep(1)} aria-expanded={step===1}><span>1</span>创建项目{step!==1 && <small>{draft.name}</small>}<Icon name={step===1?"chevron-down":"chevron-right"} size={16}/></button>
        {step===1 && <div className="qp-form">
          <ProjectIntakeFields value={draft} update={update} onError={setError} disabled={isBusy}/>
          <button type="button" className="qp-btn primary" onClick={advance}>理解需求<Icon name="arrow-right" size={15}/></button>
        </div>}
      </section>
      <section className="qp-panel qp-step">
        <button type="button" className="qp-step-title" disabled={furthest<2} aria-label="展开理解需求" onClick={advance} aria-expanded={step===2}><span>2</span>理解需求<Icon name={step===2?"chevron-down":"chevron-right"} size={16}/></button>
        {step===2 && <div className="qp-form">
          <div className="qp-research-columns" aria-busy={analyzing}>
            <section className="qp-brief"><h3><Icon name="bulb"/>AI 需求理解</h3>
              <p>{analyzing ? '正在结合目标、背景和资料分析…' : analysis?.summary || '等待 AI 理解需求。'}</p>
              {!analyzing && needsUpdate && analysis && <small className="qp-muted">上次理解 · 待更新</small>}
              {!analyzing && !!analysis?.attachments?.length && <details className="qp-analysis-files">
                <summary>附件读取情况 · {analysis.attachments.length}</summary>
                <ul>{analysis.attachments.map((file,i)=><li key={i}>{file.name} · {{read:'已读取',partial:'读取了部分内容',unsupported:'该格式暂不支持',failed:'读取失败',empty:'没有可读内容'}[file.status]}</li>)}</ul>
              </details>}
            </section>
            <section className="qp-recommendations"><h3><Icon name="link"/>相关知识与灵感</h3>
              {!analyzing && !!analysis?.recommendations?.length && <small className="qp-muted">勾选的资料将在项目任务间共享</small>}
              {!analyzing && analysis?.recommendations?.length ? analysis.recommendations.map(row=><div className="qp-knowledge-pick" key={row.id}>
                <label><input type="checkbox" checked={!omitted.includes(row.id)} onChange={event=>setOmitted(current=>event.target.checked?current.filter(id=>id!==row.id):[...current,row.id])}/><strong>{row.title}</strong></label>
                <p>{row.use}</p>
                <details><summary>查看依据 · {row.kind}</summary><p>{row.reason}</p><blockquote>{row.quote}</blockquote></details>
              </div>): <p className="qp-muted">{analyzing?'正在筛选可复用的资料…':analysis?'没有找到适合这个项目的资料。':'分析后显示可用的资料。'}</p>}
            </section>
            <section className="qp-create-questions"><h3><Icon name="help-circle"/>待确认的问题</h3>
              {!analyzing && analysis?.questions.length ? <ol>{analysis.questions.map((question,index)=><li key={index}>{question}</li>)}</ol> : <p className="qp-muted">{analyzing?'正在检查信息缺口…':analysis?'暂无需要补充的问题。':'分析后显示需要你补充的问题。'}</p>}
            </section>
          </div>
          <label>补充资料或回答<textarea value={draft.supplement} maxLength={Math.max(0,16000-draft.context.length-2)} rows={2} onChange={event=>update('supplement',event.target.value)}/></label>
          <div className="qp-actions">
            <button type="button" className="qp-btn" disabled={analyzing} onClick={()=>void runAnalysis()}>{analyzing?'正在理解…':analysis?'更新理解':'重试理解'}</button>
            {error && analysis && needsUpdate && <button type="button" className="qp-quiet" onClick={()=>{setAnalysis(undefined);setNeedsUpdate(false);setOmitted([]);showStep(3);}}>手动创建</button>}
            <button type="button" className="qp-btn" disabled={analyzing} onClick={()=>showStep(3)}>校准任务<Icon name="arrow-right" size={15}/></button>
          </div>
        </div>}
      </section>
      <section className="qp-panel qp-step">
        <button type="button" className="qp-step-title" aria-label="展开校准任务" aria-expanded={step===3} disabled={furthest<3 || !draft.name.trim() || !draft.goal.trim()} onClick={()=>showStep(3)}>
          <span>3</span>校准任务{!!draft.tasks.length && <small>{draft.tasks.length} 项</small>}<Icon name={step===3?"chevron-down":"chevron-right"} size={16}/>
        </button>
        {step===3 && <>
        <div className="qp-actions qp-draft-tools">
          <button type="button" className="qp-btn" onClick={()=>add()}><Icon name="plus" size={15}/>添加任务</button>
          <button type="button" className="qp-btn" disabled={analyzing} onClick={()=>void runAnalysis()}><Icon name="bulb" size={15}/>AI 拆解</button>
          {!!confirmed?.tasks.length && <button type="button" className="qp-btn" onClick={()=>{setTasks(confirmed.tasks);setSelected(confirmed.tasks[0].key);setAnalysis({...confirmed,tasks:[]});}}>采用本次拆解</button>}
          <button type="button" className="qp-btn" disabled={!undo.length} onClick={()=>{update('tasks',undo.at(-1)!);setUndo(prev=>prev.slice(0,-1));}}><Icon name="undo" size={14}/>撤销</button>
        </div>
        {!!confirmed?.tasks.length && <details className="qp-draft-preview"><summary>查看 {confirmed.tasks.length} 条建议</summary><ul>{confirmed.tasks.map(task=><li key={task.key}>{task.title}</li>)}</ul></details>}
        <div className="qp-calibrate">
          <div className="qp-draft-tree" aria-label="任务草稿">
            {draft.tasks.length ? draft.tasks.map(task=><div key={task.key} draggable onDragStart={event=>{drag.current=task.key;event.dataTransfer.setData('text/plain',task.key);}} onDragEnd={()=>{drag.current='';}} onDragOver={event=>event.preventDefault()} onDrop={event=>{event.preventDefault();reorder(drag.current,task,event);drag.current='';}}
              className={'qp-draft-row'+(selected===task.key?' is-picked':'')} style={{paddingInlineStart:10+16*draftDepth(task,labels)}}>
              <Icon name="grip" size={13}/><input type="checkbox" aria-label={(task.title||'未命名任务')+' 纳入项目'} checked={task.include} onChange={event=>edit(task.key,{include:event.target.checked})}/><button type="button" className="qp-quiet" onClick={()=>setSelected(task.key)}>{task.title||'未命名任务'}</button>
            </div>) : <p className="qp-muted">还没有任务。可以手动添加或让 AI 拆解。</p>}
          </div>
          {current && <div className="qp-draft-detail qp-form"><h3><Icon name="folder" size={18}/>{current.title || '未命名任务'}</h3>
            <label>任务名称<input value={current.title} maxLength={200} onChange={event=>edit(current.key,{title:event.target.value})}/></label>
            <label>任务目标<textarea rows={2} placeholder="这项任务要解决什么问题？" maxLength={2000} value={current.goal??''} onChange={event=>edit(current.key,{goal:event.target.value||undefined})}/></label>
            <label>预期成果<textarea rows={2} maxLength={2000} placeholder="交付什么，包含哪些内容？" value={current.expected} onChange={event=>edit(current.key,{expected:event.target.value})}/></label>
            <label>验收标准<textarea rows={4} maxLength={12000} placeholder="每行一条可核对的条件" value={current.criteria?.join('\n')??''} onChange={event=>edit(current.key,{criteria:event.target.value?event.target.value.split('\n'):undefined})}/></label>
            <label>上级任务<select value={current.parentKey??''} onChange={event=>setTasks(draft.tasks.map(task=>task.key===current.key?{...task,parentKey:event.target.value||undefined}:task))}>
              <option value="">主任务</option>{draft.tasks.filter(task=>task.key!==current.key).map(task=><option key={task.key} value={task.key}>{task.title||'未命名任务'}</option>)}
            </select></label>
            <div className="qp-actions">
              <button type="button" className="qp-quiet" onClick={()=>add(current.key)}>拆出子任务</button>
              <button type="button" className="qp-quiet" disabled={draft.tasks[0]===current} onClick={()=>{
                const before = draft.tasks[draft.tasks.indexOf(current)-1];
                if(before) {setTasks(removeDraft(draft.tasks,current.key).map(task=>task.key===before.key?{...task,title:[task.title,current.title].filter(Boolean).join(' / '),expected:[task.expected,current.expected].filter(Boolean).join('\n'),goal:[task.goal,current.goal].filter(Boolean).join('\n')||undefined,criteria:task.criteria||current.criteria?[...(task.criteria??[]),...(current.criteria??[])]:undefined}:task)); setSelected(before.key);}
              }}>并入上一项</button>
              <button type="button" className="qp-quiet" onClick={()=>{setTasks(removeDraft(draft.tasks,current.key));setSelected('');}}>移除</button>
            </div>
          </div>}
        </div>
        </>}
      </section>
    </fieldset>
    {error && <p className="qp-error" role="alert">{error}</p>}
    {creationConflict && <ProjectConflictActions disabled={isBusy} onUse={()=>void usePreviouslyCreated()} onNew={()=>{
      update('id',crypto.randomUUID());setCreationConflict(undefined);setError('');
    }}/>}
    <footer className="qp-create-footer"><span role="status" className="qp-save-message">{message}</span><button type="button" className="qp-btn" disabled={isBusy} onClick={()=>void save()}>保存草稿</button><button type="button" className="qp-btn primary" disabled={isBusy||analyzing||step===1||(!confirmed && step===2)||!!analysis && needsUpdate} onClick={()=>void create()}><Icon name="check" size={16}/>确认创建</button></footer>
  </main>;
}
